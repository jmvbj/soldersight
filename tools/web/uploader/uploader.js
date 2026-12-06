/*
 * SolderSight 上传工具逻辑（UMD；浏览器全局 SolderSightUploader，Node 中 require）。
 *
 * 纯函数为主，网络与随机数通过参数注入，便于在 Node 下自检。
 * 校验规则与 Assets/SolderSight/logic/remoteLoader.ts、repository.ts 保持一致：
 *   - 序列化后 ≤ 2,000,000 字节（UTF-8）、元件 ≤ 500、焊盘总数 ≤ 4000
 *   - 不得含网络名字段（键名 net / net_name / netname，递归）
 *   - Board_Repository 的结构规则（side、board、元件字段、焊盘 UV 容差 0.02 等）
 * 短码：字符集 ABCDEFGHJKLMNPQRSTUVWXYZ23456789，长度 6。
 *
 * 安全：本文件不含任何地址、密钥或令牌；它们只由用户在页面输入。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./parser.js'));
  } else {
    root.SolderSightUploader = factory(root.SolderSightParser);
  }
})(typeof self !== 'undefined' ? self : this, function (Parser) {
  'use strict';

  var SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var SHORT_CODE_LENGTH = 6;
  var LIMITS = { maxBytes: 2000000, maxComponents: 500, maxPads: 4000 };
  var MAX_ATTEMPTS = 5;
  var UV_TOLERANCE = 0.02;
  var COMPONENT_TYPES = [
    'res_0603', 'cap', 'diode_esd', 'ic', 'transistor', 'connector', 'testpoint',
    'res_0402', 'res_0805', 'res_1206', 'cap_1206', 'cap_electrolytic',
    'sot23_5', 'ic_soic', 'ic_qfn', 'through_hole', 'other'
  ];

  // ------------------------------ 短码 ------------------------------

  function isValidShortCode(code) {
    if (typeof code !== 'string' || code.length !== SHORT_CODE_LENGTH) return false;
    for (var i = 0; i < code.length; i++) {
      if (SHORT_CODE_ALPHABET.indexOf(code.charAt(i)) < 0) return false;
    }
    return true;
  }

  /** 去全部空白、仅 ASCII 小写转大写（与 remoteLoader.ts 一致）。 */
  function normalizeShortCode(input) {
    if (typeof input !== 'string') return '';
    return input.replace(/\s+/g, '').replace(/[a-z]/g, function (c) { return c.toUpperCase(); });
  }

  /**
   * 生成 6 位短码。randomBytes(n) 须返回 n 个 0~255 的随机字节（Uint8Array 或数组）。
   * 用拒绝采样避免取模偏差：字符集 32 个字符，byte & 31 恰好均匀，无需拒绝。
   */
  function generateShortCode(randomBytes) {
    var bytes = randomBytes(SHORT_CODE_LENGTH);
    if (!bytes || bytes.length < SHORT_CODE_LENGTH) throw new Error('随机数源返回的字节不足');
    var out = '';
    for (var i = 0; i < SHORT_CODE_LENGTH; i++) out += SHORT_CODE_ALPHABET.charAt(bytes[i] & 31);
    return out;
  }

  /** 浏览器 / Node 的默认随机源（crypto.getRandomValues）。 */
  function defaultRandomBytes(n) {
    var c = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
    if (!c || typeof c.getRandomValues !== 'function') {
      throw new Error('当前环境没有 crypto.getRandomValues，无法安全生成短码');
    }
    return c.getRandomValues(new Uint8Array(n));
  }

  // ------------------------------ 校验 ------------------------------

  function utf8ByteLength(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length &&
               s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }

  function isObject(x) { return typeof x === 'object' && x !== null && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  function containsNetField(x) {
    if (Array.isArray(x)) return x.some(containsNetField);
    if (isObject(x)) {
      return Object.keys(x).some(function (k) {
        return /^net(_?name)?$/i.test(k) || containsNetField(x[k]);
      });
    }
    return false;
  }

  /** 去掉 UTF-8 BOM（parser.js 不去 BOM，上传页在调用前处理）。 */
  function stripBom(text) {
    return typeof text === 'string' && text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  }

  /**
   * 上传前校验。返回 { ok:true, stats } 或 { ok:false, reason }。不抛出。
   * 与 remoteLoader.validateBoardObject + BoardRepository.fromObject 同规则。
   */
  function validateBoardData(data) {
    try {
      if (!isObject(data)) return { ok: false, reason: '板子数据根节点不是对象' };

      var comps0 = data.components;
      var pads = 0;
      if (Array.isArray(comps0)) {
        if (comps0.length > LIMITS.maxComponents) {
          return { ok: false, reason: '元件数 ' + comps0.length + ' 超过上限 ' + LIMITS.maxComponents };
        }
        comps0.forEach(function (c) {
          if (isObject(c) && Array.isArray(c.pads)) pads += c.pads.length;
        });
        if (pads > LIMITS.maxPads) {
          return { ok: false, reason: '焊盘总数 ' + pads + ' 超过上限 ' + LIMITS.maxPads };
        }
      }

      var text;
      try { text = JSON.stringify(data); } catch (e) { return { ok: false, reason: '无法序列化: ' + e.message }; }
      var bytes = utf8ByteLength(text);
      if (bytes > LIMITS.maxBytes) {
        return { ok: false, reason: '数据大小 ' + bytes + ' 字节，超过上限 ' + LIMITS.maxBytes };
      }

      if (containsNetField(data)) return { ok: false, reason: '数据中不应包含网络名字段' };
      if (data.side !== 'B.Cu' && data.side !== 'F.Cu') {
        return { ok: false, reason: 'side 必须为 "F.Cu" 或 "B.Cu"，收到 ' + JSON.stringify(data.side) };
      }

      if (data.component_count !== undefined &&
          !(isNum(data.component_count) && Math.floor(data.component_count) === data.component_count &&
            data.component_count >= 0)) {
        return { ok: false, reason: 'component_count 不是非负整数' };
      }

      var info = data.board;
      if (!isObject(info)) return { ok: false, reason: '缺少 board 板框信息' };
      var bk = ['width_mm', 'height_mm', 'x_min', 'x_max', 'y_min', 'y_max'];
      for (var i = 0; i < bk.length; i++) {
        if (!isNum(info[bk[i]])) return { ok: false, reason: 'board.' + bk[i] + ' 不是有效数值' };
      }
      if (!Array.isArray(comps0)) return { ok: false, reason: 'components 不是数组' };
      if (data.component_count !== undefined && comps0.length !== data.component_count) {
        return { ok: false, reason: '元件数量应为 ' + data.component_count + '，实际为 ' + comps0.length };
      }

      var seen = {};
      for (var k = 0; k < comps0.length; k++) {
        var c = comps0[k];
        var where = 'components[' + k + ']';
        if (!isObject(c)) return { ok: false, reason: where + ' 不是对象' };
        if (typeof c.ref !== 'string' || c.ref === '') return { ok: false, reason: where + '.ref 缺失或为空' };
        if (Object.prototype.hasOwnProperty.call(seen, c.ref)) return { ok: false, reason: '位号重复: ' + c.ref };
        seen[c.ref] = true;
        if (typeof c.value !== 'string') return { ok: false, reason: c.ref + '.value 不是字符串' };
        if (typeof c.footprint !== 'string') return { ok: false, reason: c.ref + '.footprint 不是字符串' };
        if (COMPONENT_TYPES.indexOf(c.type) < 0) {
          return { ok: false, reason: c.ref + '.type 非法: ' + JSON.stringify(c.type) };
        }
        if (!isNum(c.group)) return { ok: false, reason: c.ref + '.group 不是有效数值' };
        if (!isNum(c.rotation)) return { ok: false, reason: c.ref + '.rotation 不是有效数值' };
        if (!isObject(c.center) || !isNum(c.center.u) || !isNum(c.center.v)) {
          return { ok: false, reason: c.ref + '.center 缺失或不是有效 UV' };
        }
        if (c.polarity !== undefined) {
          var p = c.polarity;
          if (!isObject(p) || !isObject(p.pin1) || !isNum(p.pin1.u) || !isNum(p.pin1.v) ||
              typeof p.direction !== 'string') {
            return { ok: false, reason: c.ref + '.polarity 结构非法' };
          }
        }
        if (!Array.isArray(c.pads) || c.pads.length === 0) {
          return { ok: false, reason: c.ref + '.pads 缺失或为空' };
        }
        var ids = {};
        for (var j = 0; j < c.pads.length; j++) {
          var pad = c.pads[j];
          var pw = c.ref + '.pads[' + j + ']';
          if (!isObject(pad)) return { ok: false, reason: pw + ' 不是对象' };
          if (typeof pad.id !== 'string' || pad.id === '') return { ok: false, reason: pw + '.id 缺失或为空' };
          if (Object.prototype.hasOwnProperty.call(ids, pad.id)) {
            return { ok: false, reason: c.ref + ' 焊盘编号重复: ' + pad.id };
          }
          ids[pad.id] = true;
          var fk = ['u', 'v', 'w_mm', 'h_mm'];
          for (var q = 0; q < fk.length; q++) {
            if (!isNum(pad[fk[q]])) return { ok: false, reason: pw + '.' + fk[q] + ' 不是有效数值' };
          }
          if (pad.u < -UV_TOLERANCE || pad.u > 1 + UV_TOLERANCE ||
              pad.v < -UV_TOLERANCE || pad.v > 1 + UV_TOLERANCE) {
            return { ok: false, reason: pw + ' 超出板面范围: u=' + pad.u + ', v=' + pad.v };
          }
        }
      }

      var types = {};
      comps0.forEach(function (cc) { types[cc.type] = (types[cc.type] || 0) + 1; });
      return {
        ok: true,
        stats: {
          bytes: bytes,
          components: comps0.length,
          pads: pads,
          types: types,
          boardId: typeof data.board_id === 'string' ? data.board_id : '',
          side: data.side,
          widthMm: info.width_mm,
          heightMm: info.height_mm
        }
      };
    } catch (e) {
      return { ok: false, reason: '未预期错误: ' + (e && e.message ? e.message : String(e)) };
    }
  }

  // ------------------------------ 转换 ------------------------------

  /** 从 .kicad_pcb 文本生成 Board_Data（本地解析，原文不会被上传）。失败时抛出 Parser 的异常。 */
  function boardFromPcbText(text, side) {
    return Parser.parseBoard(stripBom(text), side);
  }

  /** 从 board.json 文本得到对象；失败返回 {ok:false, reason}。 */
  function boardFromJsonText(text) {
    try {
      var data = JSON.parse(stripBom(text));
      return { ok: true, board: data };
    } catch (e) {
      return { ok: false, reason: 'JSON 解析失败: ' + e.message };
    }
  }

  // ------------------------------ 上传 ------------------------------

  /** 规范化并检查 Supabase 地址，返回去掉末尾斜杠的 https 地址；非法抛出。 */
  function normalizeBaseUrl(url) {
    var base = String(url || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+/i.test(base)) throw new Error('Supabase 地址必须是 https:// 开头');
    return base;
  }

  /** 构造插入请求（只用匿名密钥，不要求返回内容，避免依赖 select 权限）。 */
  function buildInsertRequest(cfg, code, board) {
    var base = normalizeBaseUrl(cfg && cfg.baseUrl);
    var key = String((cfg && cfg.anonKey) || '').trim();
    if (!key) throw new Error('缺少匿名密钥');
    if (!isValidShortCode(code)) throw new Error('短码非法');
    return {
      url: base + '/rest/v1/boards',
      init: {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify({ code: code, board_json: board })
      }
    };
  }

  /**
   * 上传：校验 → 生成短码 → POST；HTTP 409 视为短码冲突，重新生成，最多 5 次。
   * deps: { fetch, randomBytes, maxAttempts }
   * 返回 { ok:true, code, attempts } 或 { ok:false, reason, attempts }。不抛出。
   * 失败不改动传入的 board，调用方的文件选择状态不受影响。
   */
  function uploadBoard(cfg, board, deps) {
    deps = deps || {};
    var doFetch = deps.fetch || (typeof fetch === 'function' ? fetch : null);
    var rnd = deps.randomBytes || defaultRandomBytes;
    var max = deps.maxAttempts || MAX_ATTEMPTS;

    var v = validateBoardData(board);
    if (!v.ok) return Promise.resolve({ ok: false, reason: '校验失败: ' + v.reason, attempts: 0 });
    if (!doFetch) return Promise.resolve({ ok: false, reason: '当前环境不支持 fetch', attempts: 0 });

    var attempts = 0;
    function step() {
      if (attempts >= max) {
        return Promise.resolve({ ok: false, reason: '短码连续冲突 ' + max + ' 次，已放弃，请稍后重试', attempts: attempts });
      }
      attempts += 1;
      var code, req;
      try {
        code = generateShortCode(rnd);
        req = buildInsertRequest(cfg, code, board);
      } catch (e) {
        return Promise.resolve({ ok: false, reason: e.message, attempts: attempts });
      }
      return Promise.resolve()
        .then(function () { return doFetch(req.url, req.init); })
        .then(function (resp) {
          if (resp.status === 409) return step();
          if (resp.status >= 200 && resp.status < 300) return { ok: true, code: code, attempts: attempts };
          var hint = '';
          if (resp.status === 401 || resp.status === 403) hint = '（密钥无效，或 RLS 策略/权限未按 schema.sql 配置）';
          else if (resp.status === 404) hint = '（地址错误，或 boards 表尚未创建）';
          return { ok: false, reason: '上传失败，HTTP ' + resp.status + hint, attempts: attempts };
        }, function (e) {
          return { ok: false, reason: '网络错误: ' + (e && e.message ? e.message : String(e)), attempts: attempts };
        });
    }
    return step();
  }

  return {
    SHORT_CODE_ALPHABET: SHORT_CODE_ALPHABET,
    SHORT_CODE_LENGTH: SHORT_CODE_LENGTH,
    LIMITS: LIMITS,
    MAX_ATTEMPTS: MAX_ATTEMPTS,
    isValidShortCode: isValidShortCode,
    normalizeShortCode: normalizeShortCode,
    generateShortCode: generateShortCode,
    defaultRandomBytes: defaultRandomBytes,
    stripBom: stripBom,
    validateBoardData: validateBoardData,
    boardFromPcbText: boardFromPcbText,
    boardFromJsonText: boardFromJsonText,
    normalizeBaseUrl: normalizeBaseUrl,
    buildInsertRequest: buildInsertRequest,
    uploadBoard: uploadBoard
  };
});
