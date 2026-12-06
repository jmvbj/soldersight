/*
 * SolderSight 浏览器端 Parser（tools/parse_pcb.py 的 JavaScript 移植）。
 *
 * 通用模块（UMD）：浏览器中以 <script> 引入后使用全局 SolderSightParser；
 * Node 中用 require('./parser.js')。不依赖任何打包工具或第三方库。
 *
 * 一致性约定（与 Python 版逐字段、逐数值一致）：
 * - 所有数值先经 r4（保留 4 位小数，精确十进制值四舍六入，恰好平局取偶，与 Python round 相同）。
 * - board_id 规范化字符串中的数值格式化 fixed() 与 Python 版 fixed() 的平局规则一致：
 *   正数平局远离 0，负数平局靠近 0。
 * - 字符串比较按 Unicode 码点（与 Python 一致）。
 * - 不输出任何网络名。
 *
 * 接口：
 *   parseBoard(text, side = 'B.Cu') -> Board_Data 对象（schema_version 2）
 *   collectWarnings(data) -> string[]
 *   countTypes(components) -> { 类型: 数量 }
 *   computeBoardId(data) / boardIdCanonical(data) / fnv1a32(text)
 *   异常：SideError（side 非法，对应 Python 退出码 2）、ParseError（内容问题，退出码 1）、
 *         NoEdgeCutsError（继承 ParseError，无 Edge.Cuts）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SolderSightParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------
  // 常量
  // ---------------------------------------------------------------------

  var SCHEMA_VERSION = 2;
  var SIDES = ['F.Cu', 'B.Cu'];
  var DEFAULT_SIDE = 'B.Cu';
  var MIN_BOARD_MM = 1.0;
  var MAX_BOARD_MM = 500.0;
  var UV_TOLERANCE = 0.02;

  var TYPE_TO_GROUP = {
    res_0402: 1,
    res_0603: 1,
    res_0805: 1,
    res_1206: 1,
    cap: 2,
    cap_1206: 2,
    diode_esd: 3,
    ic: 4,
    ic_soic: 4,
    ic_qfn: 4,
    transistor: 5,
    sot23_5: 5,
    connector: 6,
    testpoint: 7,
    cap_electrolytic: 8,
    through_hole: 8,
    other: 9
  };

  var POLAR_TYPES = ['diode_esd', 'ic', 'transistor'];

  // ---------------------------------------------------------------------
  // 异常类型
  // ---------------------------------------------------------------------

  function ParseError(message) {
    this.name = 'ParseError';
    this.message = message;
    this.stack = new Error(message).stack;
  }
  ParseError.prototype = Object.create(Error.prototype);
  ParseError.prototype.constructor = ParseError;

  function NoEdgeCutsError(message) {
    ParseError.call(this, message);
    this.name = 'NoEdgeCutsError';
  }
  NoEdgeCutsError.prototype = Object.create(ParseError.prototype);
  NoEdgeCutsError.prototype.constructor = NoEdgeCutsError;

  function SideError(message) {
    this.name = 'SideError';
    this.message = message;
    this.stack = new Error(message).stack;
  }
  SideError.prototype = Object.create(Error.prototype);
  SideError.prototype.constructor = SideError;

  // ---------------------------------------------------------------------
  // 数值与字符串工具（与 Python 行为对齐）
  // ---------------------------------------------------------------------

  /** 非负数 ax 按精确十进制值保留 d 位小数；mode 决定恰好平局时的取舍：up 远离 0、down 靠近 0、even 取偶。 */
  function absDecimal(ax, d, mode) {
    var full = ax.toFixed(100);
    var cut = full.indexOf('.') + 1 + d;
    var rest = full.slice(cut);
    if (!/^50*$/.test(rest)) {
      return ax.toFixed(d); // 非平局：toFixed 取最近值，无歧义
    }
    var keep = full.slice(0, cut);
    if (d === 0) keep = keep.slice(0, -1);
    if (mode === 'down') return keep;
    if (mode === 'even') {
      var last = keep.charAt(keep.length - 1);
      if (last === '.') last = keep.charAt(keep.length - 2);
      if ((last.charCodeAt(0) - 48) % 2 === 0) return keep;
    }
    return ax.toFixed(d); // 平局远离 0
  }

  function isNegative(x) {
    return x < 0 || (x === 0 && 1 / x < 0);
  }

  /** 保留 4 位小数，避免 -0.0；平局取偶，等价 Python round(v, 4)。 */
  function r4(v) {
    if (!isFinite(v)) return v;
    var neg = v < 0;
    var r = Number(absDecimal(Math.abs(v), 4, 'even'));
    if (neg) r = -r;
    return r === 0 ? 0 : r;
  }

  /** 等价 Python "%.{d}f" % x（平局取偶）。 */
  function fmtF(x, d) {
    return (isNegative(x) ? '-' : '') + absDecimal(Math.abs(x), d, 'even');
  }

  /** 等价 Python 版 fixed()：正数平局远离 0，负数平局靠近 0。 */
  function fixed(x, d) {
    var neg = isNegative(x);
    return (neg ? '-' : '') + absDecimal(Math.abs(x), d, x >= 0 ? 'up' : 'down');
  }

  /** Python 浮点取模：结果与除数同号。 */
  function pmod(a, b) {
    var r = a % b;
    if (r !== 0 && (r < 0) !== (b < 0)) r += b;
    return r;
  }

  /** Python round(x) 取整（平局取偶）。 */
  function roundHalfEven(x) {
    var f = Math.floor(x);
    var diff = x - f;
    if (diff < 0.5) return f;
    if (diff > 0.5) return f + 1;
    return f % 2 === 0 ? f : f + 1;
  }

  /** 按 Unicode 码点比较字符串（与 Python 一致）。 */
  function cmpStr(a, b) {
    if (a === b) return 0;
    var i = 0;
    var j = 0;
    while (i < a.length && j < b.length) {
      var ca = a.codePointAt(i);
      var cb = b.codePointAt(j);
      if (ca !== cb) return ca < cb ? -1 : 1;
      i += ca > 0xffff ? 2 : 1;
      j += cb > 0xffff ? 2 : 1;
    }
    if (i < a.length) return 1;
    if (j < b.length) return -1;
    return 0;
  }

  function cmpNum(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function toFloat(v) {
    var s = String(v).trim();
    var n = s === '' ? NaN : Number(s);
    if (isNaN(n)) throw new ParseError('无法把 ' + JSON.stringify(String(v)) + ' 转换为数值');
    return n;
  }

  // ---------------------------------------------------------------------
  // S 表达式解析（显式栈）
  // ---------------------------------------------------------------------

  function tokenizeParse(text) {
    var stack = [];
    var rootList = [];
    var cur = rootList;
    var i = 0;
    var n = text.length;
    while (i < n) {
      var ch = text.charAt(i);
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
        i += 1;
      } else if (ch === '(') {
        var nl = [];
        cur.push(nl);
        stack.push(cur);
        cur = nl;
        i += 1;
      } else if (ch === ')') {
        if (stack.length === 0) {
          throw new ParseError("括号不匹配：多余的 ')'（位置 " + i + '）');
        }
        cur = stack.pop();
        i += 1;
      } else if (ch === '"') {
        i += 1;
        var buf = [];
        while (i < n && text.charAt(i) !== '"') {
          if (text.charAt(i) === '\\' && i + 1 < n) {
            var nxt = text.charAt(i + 1);
            buf.push(nxt === 'n' ? '\n' : nxt === 't' ? '\t' : nxt);
            i += 2;
          } else {
            buf.push(text.charAt(i));
            i += 1;
          }
        }
        if (i >= n) throw new ParseError('字符串未闭合');
        i += 1;
        cur.push(buf.join(''));
      } else {
        var j = i;
        while (j < n) {
          var c = text.charAt(j);
          if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '(' || c === ')') break;
          j += 1;
        }
        cur.push(text.slice(i, j));
        i = j;
      }
    }
    if (stack.length > 0) throw new ParseError("括号不匹配：缺少 ')'");
    if (rootList.length === 0) throw new ParseError('文件内容为空');
    return rootList;
  }

  // ---------------------------------------------------------------------
  // S 表达式辅助查询
  // ---------------------------------------------------------------------

  function head(node) {
    if (Array.isArray(node) && node.length > 0 && typeof node[0] === 'string') return node[0];
    return null;
  }

  function children(node, name) {
    var out = [];
    for (var k = 1; k < node.length; k++) {
      if (head(node[k]) === name) out.push(node[k]);
    }
    return out;
  }

  function child(node, name) {
    for (var k = 1; k < node.length; k++) {
      if (head(node[k]) === name) return node[k];
    }
    return null;
  }

  function getAt(node) {
    var at = child(node, 'at');
    if (at === null || at.length < 3) return [0.0, 0.0, 0.0];
    var x = toFloat(at[1]);
    var y = toFloat(at[2]);
    var rot = at.length > 3 ? toFloat(at[3]) : 0.0;
    return [x, y, rot];
  }

  function getProperty(fp, key) {
    var props = children(fp, 'property');
    for (var k = 0; k < props.length; k++) {
      var p = props[k];
      if (p.length >= 3 && p[1] === key) return String(p[2]);
    }
    return '';
  }

  // ---------------------------------------------------------------------
  // 类型归类（12 级规则，顺序即优先级）
  // ---------------------------------------------------------------------

  function classify(ref, footprint, descr, value, throughHole) {
    var text = (footprint + ' ' + descr + ' ' + value).toLowerCase();
    var prefix = '';
    var chars = Array.from(ref);
    for (var k = 0; k < chars.length; k++) {
      if (/^\p{L}$/u.test(chars[k])) prefix += chars[k];
      else break;
    }
    prefix = prefix.toUpperCase();

    function has() {
      for (var a = 0; a < arguments.length; a++) {
        if (text.indexOf(arguments[a]) !== -1) return true;
      }
      return false;
    }

    if (prefix === 'TP' || has('testpoint', 'test point')) return 'testpoint';
    if (throughHole || has('tht', 'dip', 'pinheader')) return 'through_hole';
    if (prefix === 'R' || has('resistor')) {
      if (has('0402')) return 'res_0402';
      if (has('0805')) return 'res_0805';
      if (has('1206')) return 'res_1206';
      return 'res_0603';
    }
    if (prefix === 'C' || has('capacitor')) {
      if (has('cp_', 'elec', 'electrolytic')) return 'cap_electrolytic';
      if (has('1206')) return 'cap_1206';
      return 'cap';
    }
    if (prefix === 'D' || has('diode', 'esd')) return 'diode_esd';
    if (has('sot-23-5', 'sot-23-6')) return 'sot23_5';
    if (prefix === 'Q' || has('transistor', 'sot-23')) return 'transistor';
    if (prefix === 'J' || has('connector', 'fpc', 'tf-', 'tf_', 'card', 'micro sd')) return 'connector';
    if (has('qfn', 'dfn', 'lga')) return 'ic_qfn';
    if (has('soic', 'sop', 'esop', 'tssop')) return 'ic_soic';
    if (prefix === 'U') return 'ic';
    return 'other';
  }

  // ---------------------------------------------------------------------
  // 坐标换算
  // ---------------------------------------------------------------------

  function makeFrame(xMin, xMax, yMin, yMax) {
    return {
      x_min: xMin,
      x_max: xMax,
      y_min: yMin,
      y_max: yMax,
      width: xMax - xMin,
      height: yMax - yMin
    };
  }

  function checkSide(side) {
    if (SIDES.indexOf(side) === -1) {
      throw new SideError('--side 取值必须是 ' + SIDES.join(' 或 ') + '，实际为 ' + JSON.stringify(side));
    }
    return side;
  }

  function toUv(x, y, frame, side) {
    var v = (y - frame.y_min) / frame.height;
    var u;
    if (side === 'F.Cu') u = (x - frame.x_min) / frame.width;
    else u = (frame.x_max - x) / frame.width;
    return [u, v];
  }

  var DEG_TO_RAD = Math.PI / 180.0; // 与 CPython math.radians 的常量一致

  function rotate(px, py, rotDeg) {
    var a = rotDeg * DEG_TO_RAD;
    var c = Math.cos(a);
    var s = Math.sin(a);
    return [px * c + py * s, -px * s + py * c];
  }

  function viewRotation(rot, side) {
    if (side === 'F.Cu') return pmod(rot, 360.0);
    return pmod(180.0 - rot, 360.0);
  }

  // ---------------------------------------------------------------------
  // 板框（Edge.Cuts 包围盒）
  // ---------------------------------------------------------------------

  function xy(node) {
    if (node === null || node === undefined || node.length < 3) return null;
    return [toFloat(node[1]), toFloat(node[2])];
  }

  function arcPoints(start, mid, end) {
    var pts = [start, end];
    var ax = start[0], ay = start[1];
    var bx = mid[0], by = mid[1];
    var cx = end[0], cy = end[1];
    var d = 2.0 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) {
      pts.push(mid);
      return pts;
    }
    var a2 = ax * ax + ay * ay;
    var b2 = bx * bx + by * by;
    var c2 = cx * cx + cy * cy;
    var ox = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    var oy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    var r = Math.hypot(ax - ox, ay - oy);
    var tau = 2.0 * Math.PI;
    var aS = Math.atan2(ay - oy, ax - ox);
    var aM = Math.atan2(by - oy, bx - ox);
    var aE = Math.atan2(cy - oy, cx - ox);
    var ccwMid = pmod(aM - aS, tau);
    var ccwEnd = pmod(aE - aS, tau);
    var sweepStart, sweep;
    if (ccwMid <= ccwEnd) {
      sweepStart = aS;
      sweep = ccwEnd;
    } else {
      sweepStart = aE;
      sweep = pmod(aS - aE, tau);
    }
    for (var k = 0; k < 4; k++) {
      var ang = (k * Math.PI) / 2.0;
      if (pmod(ang - sweepStart, tau) <= sweep) {
        pts.push([ox + r * Math.cos(ang), oy + r * Math.sin(ang)]);
      }
    }
    return pts;
  }

  function legacyArcPoints(center, end, angleDeg) {
    var ox = center[0], oy = center[1];
    var r = Math.hypot(end[0] - ox, end[1] - oy);
    var a0 = Math.atan2(end[1] - oy, end[0] - ox);
    var a1 = a0 + angleDeg * DEG_TO_RAD;
    var pts = [end, [ox + r * Math.cos(a1), oy + r * Math.sin(a1)]];
    var lo = a1 >= a0 ? a0 : a1;
    var hi = a1 >= a0 ? a1 : a0;
    var tau = 2.0 * Math.PI;
    var sweep = hi - lo;
    if (sweep >= tau) return [[ox - r, oy - r], [ox + r, oy + r]];
    for (var k = 0; k < 4; k++) {
      var ang = (k * Math.PI) / 2.0;
      if (pmod(ang - lo, tau) <= sweep) {
        pts.push([ox + r * Math.cos(ang), oy + r * Math.sin(ang)]);
      }
    }
    return pts;
  }

  function edgeCutPoints(pcb) {
    var pts = [];
    var tags = ['gr_line', 'gr_rect', 'gr_circle', 'gr_poly', 'gr_arc', 'gr_curve'];
    for (var n = 1; n < pcb.length; n++) {
      var node = pcb[n];
      var tag = head(node);
      if (tags.indexOf(tag) === -1) continue;
      var layer = child(node, 'layer');
      if (layer === null || layer.length < 2 || layer[1] !== 'Edge.Cuts') continue;
      var p;
      if (tag === 'gr_line' || tag === 'gr_rect') {
        var keys = ['start', 'end'];
        for (var k = 0; k < keys.length; k++) {
          p = xy(child(node, keys[k]));
          if (p) pts.push(p);
        }
      } else if (tag === 'gr_circle') {
        var c = xy(child(node, 'center'));
        var e = xy(child(node, 'end'));
        if (c && e) {
          var r = Math.hypot(e[0] - c[0], e[1] - c[1]);
          pts.push([c[0] - r, c[1] - r], [c[0] + r, c[1] + r]);
        }
      } else if (tag === 'gr_poly' || tag === 'gr_curve') {
        var ptsNode = child(node, 'pts');
        if (ptsNode) {
          var xys = children(ptsNode, 'xy');
          for (var q = 0; q < xys.length; q++) {
            p = xy(xys[q]);
            if (p) pts.push(p);
          }
        }
      } else if (tag === 'gr_arc') {
        var s = xy(child(node, 'start'));
        var m = xy(child(node, 'mid'));
        var en = xy(child(node, 'end'));
        var angNode = child(node, 'angle');
        var extra;
        if (s && m && en) {
          extra = arcPoints(s, m, en);
        } else if (s && en && angNode && angNode.length > 1) {
          extra = legacyArcPoints(s, en, toFloat(angNode[1]));
        } else {
          extra = [s, m, en].filter(function (z) { return z; });
        }
        for (var z = 0; z < extra.length; z++) pts.push(extra[z]);
      }
    }
    return pts;
  }

  function computeBoardFrame(pcb) {
    var pts = edgeCutPoints(pcb);
    if (pts.length === 0) throw new NoEdgeCutsError('PCB 中没有 Edge.Cuts 图元');
    var xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (var k = 0; k < pts.length; k++) {
      if (pts[k][0] < xMin) xMin = pts[k][0];
      if (pts[k][0] > xMax) xMax = pts[k][0];
      if (pts[k][1] < yMin) yMin = pts[k][1];
      if (pts[k][1] > yMax) yMax = pts[k][1];
    }
    return makeFrame(r4(xMin), r4(xMax), r4(yMin), r4(yMax));
  }

  // ---------------------------------------------------------------------
  // 元件构建
  // ---------------------------------------------------------------------

  function buildComponent(fp, frame, side) {
    var ref = getProperty(fp, 'Reference');
    var value = getProperty(fp, 'Value');
    var footprint = fp.length > 1 ? String(fp[1]) : '';
    var descrNode = child(fp, 'descr');
    var descr = descrNode && descrNode.length > 1 ? String(descrNode[1]) : '';
    if (!descr) descr = getProperty(fp, 'Description');

    var attr = child(fp, 'attr');
    var isTht = false;
    if (attr) {
      for (var a = 1; a < attr.length; a++) {
        if (String(attr[a]) === 'through_hole') isTht = true;
      }
    }
    var ctype = classify(ref, footprint, descr, value, isTht);
    var at = getAt(fp);
    var fx = at[0], fy = at[1], frot = at[2];
    var cuv = toUv(fx, fy, frame, side);

    var pads = [];
    var padNodes = children(fp, 'pad');
    for (var k = 0; k < padNodes.length; k++) {
      var pad = padNodes[k];
      if (pad.length < 2) continue;
      var pid = String(pad[1]);
      var pat = getAt(pad);
      var d = rotate(pat[0], pat[1], frot);
      var uv = toUv(fx + d[0], fy + d[1], frame, side);
      var size = child(pad, 'size');
      var w = size && size.length > 1 ? toFloat(size[1]) : 0.0;
      var h = size && size.length > 2 ? toFloat(size[2]) : w;
      if (pmod(roundHalfEven(frot), 180) === 90) {
        var tmp = w;
        w = h;
        h = tmp;
      }
      pads.push({ id: pid, u: r4(uv[0]), v: r4(uv[1]), w_mm: r4(w), h_mm: r4(h) });
    }

    var comp = {
      ref: ref,
      value: value,
      footprint: footprint,
      type: ctype,
      group: Object.prototype.hasOwnProperty.call(TYPE_TO_GROUP, ctype) ? TYPE_TO_GROUP[ctype] : 0,
      center: { u: r4(cuv[0]), v: r4(cuv[1]) },
      rotation: r4(viewRotation(frot, side)),
      pads: pads
    };

    if (POLAR_TYPES.indexOf(ctype) !== -1 && pads.length > 0) {
      var pin1 = pads[0];
      for (var q = 0; q < pads.length; q++) {
        if (pads[q].id === '1') {
          pin1 = pads[q];
          break;
        }
      }
      comp.polarity = {
        pin1: { u: pin1.u, v: pin1.v },
        direction:
          'pin1 位于 (' + fmtF(pin1.u, 3) + ', ' + fmtF(pin1.v, 3) +
          ')，指向元件中心 (' + fmtF(comp.center.u, 3) + ', ' + fmtF(comp.center.v, 3) + ')'
      };
    }
    return comp;
  }

  /** 位号自然排序键：[字母前缀, 数字(BigInt)]。 */
  function naturalKey(ref) {
    var prefix = '';
    var num = '';
    var chars = Array.from(ref);
    for (var k = 0; k < chars.length; k++) {
      var c = chars[k];
      if (c >= '0' && c <= '9') num += c;
      else if (num === '') prefix += c;
    }
    return { prefix: prefix, num: num === '' ? BigInt(0) : BigInt(num) };
  }

  function cmpNatural(a, b) {
    var ka = naturalKey(a);
    var kb = naturalKey(b);
    return cmpStr(ka.prefix, kb.prefix) || cmpNum(ka.num, kb.num);
  }

  function parseBoard(text, side) {
    if (side === undefined || side === null) side = DEFAULT_SIDE;
    checkSide(side);
    var rootList = tokenizeParse(text);
    var pcb = rootList[0];
    if (head(pcb) !== 'kicad_pcb') throw new ParseError('根节点不是 kicad_pcb');

    var frame = computeBoardFrame(pcb);
    if (frame.width <= 0 || frame.height <= 0) {
      throw new ParseError(
        'Edge.Cuts 包围盒宽或高为 0（宽 ' + fmtF(frame.width, 4) + '，高 ' + fmtF(frame.height, 4) + '）'
      );
    }

    var components = [];
    var fps = children(pcb, 'footprint');
    for (var k = 0; k < fps.length; k++) {
      var layer = child(fps[k], 'layer');
      if (layer === null || layer.length < 2 || layer[1] !== side) continue;
      components.push(buildComponent(fps[k], frame, side));
    }
    components.sort(function (a, b) {
      return cmpNum(a.group, b.group) || cmpNatural(a.ref, b.ref) || cmpStr(a.ref, b.ref);
    });

    var data = {
      schema_version: SCHEMA_VERSION,
      board_id: '',
      component_count: components.length,
      side: side,
      board: {
        width_mm: r4(frame.width),
        height_mm: r4(frame.height),
        x_min: r4(frame.x_min),
        x_max: r4(frame.x_max),
        y_min: r4(frame.y_min),
        y_max: r4(frame.y_max)
      },
      components: components
    };
    data.board_id = computeBoardId(data);
    return data;
  }

  // ---------------------------------------------------------------------
  // Board_Id（FNV-1a 32 位）
  // ---------------------------------------------------------------------

  /**
   * 规范化字符串：side|W|H|各元件（按位号自然序）。
   * 元件内焊盘串 "id@u,v" 按完整字符串的码点序排序（与 Python 版 sorted(...) 一致）。
   */
  function boardIdCanonical(data) {
    var b = data.board;
    var parts = [data.side, fixed(b.width_mm, 2), fixed(b.height_mm, 2)];
    var comps = data.components.slice().sort(function (a, c) {
      return cmpNatural(a.ref, c.ref) || cmpStr(a.ref, c.ref);
    });
    for (var k = 0; k < comps.length; k++) {
      var pads = comps[k].pads.map(function (p) {
        return p.id + '@' + fixed(p.u, 3) + ',' + fixed(p.v, 3);
      });
      pads.sort(cmpStr);
      parts.push(comps[k].ref + ':' + pads.join(';'));
    }
    return parts.join('|');
  }

  function utf8Bytes(text) {
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var cp = text.codePointAt(i);
      if (cp > 0xffff) i += 1;
      if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd; // 孤立代理项
      if (cp < 0x80) {
        out.push(cp);
      } else if (cp < 0x800) {
        out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
      } else if (cp < 0x10000) {
        out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      }
    }
    return out;
  }

  function fnv1a32(text) {
    var h = 0x811c9dc5 >>> 0;
    var bytes = utf8Bytes(text);
    for (var k = 0; k < bytes.length; k++) {
      h = (h ^ bytes[k]) >>> 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    var hex = h.toString(16);
    while (hex.length < 8) hex = '0' + hex;
    return hex;
  }

  function computeBoardId(data) {
    return fnv1a32(boardIdCanonical(data));
  }

  // ---------------------------------------------------------------------
  // 统计与校验
  // ---------------------------------------------------------------------

  function countTypes(components) {
    var counts = {};
    for (var k = 0; k < components.length; k++) {
      var key = components[k].type || 'unknown';
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }

  function collectWarnings(data) {
    var warnings = [];
    var comps = data.components;
    if (comps.length === 0) warnings.push('未找到所选板面的元件');

    var b = data.board;
    var w = b.width_mm;
    var h = b.height_mm;
    if (!(MIN_BOARD_MM <= w && w <= MAX_BOARD_MM) || !(MIN_BOARD_MM <= h && h <= MAX_BOARD_MM)) {
      warnings.push(
        '板框尺寸异常：宽 ' + fmtF(w, 4) + ' mm，高 ' + fmtF(h, 4) + ' mm（合理范围 ' +
        MIN_BOARD_MM + '~' + MAX_BOARD_MM + ' mm）'
      );
    }

    var unknown = comps.filter(function (c) { return !c.type || c.type === 'other'; })
      .map(function (c) { return c.ref; });
    if (unknown.length > 0) warnings.push('以下元件无法归类，已归为 other：' + unknown.join(', '));

    var lo = -UV_TOLERANCE;
    var hi = 1 + UV_TOLERANCE;
    comps.forEach(function (c) {
      c.pads.forEach(function (p) {
        if (!(lo <= p.u && p.u <= hi && lo <= p.v && p.v <= hi)) {
          warnings.push(
            '元件 ' + c.ref + ' 焊盘 ' + p.id + ' 超出板面范围 (u=' + fmtF(p.u, 4) + ', v=' + fmtF(p.v, 4) + ')'
          );
        }
      });
    });
    return warnings;
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION,
    SIDES: SIDES,
    DEFAULT_SIDE: DEFAULT_SIDE,
    TYPE_TO_GROUP: TYPE_TO_GROUP,
    ParseError: ParseError,
    NoEdgeCutsError: NoEdgeCutsError,
    SideError: SideError,
    parseBoard: parseBoard,
    classify: classify,
    collectWarnings: collectWarnings,
    countTypes: countTypes,
    boardIdCanonical: boardIdCanonical,
    computeBoardId: computeBoardId,
    fnv1a32: fnv1a32,
    r4: r4,
    fixed: fixed
  };
});
