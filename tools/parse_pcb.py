#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SolderSight Parser：把 KiCad 的 .kicad_pcb 转换为所选板面（F.Cu / B.Cu）的 board.json。

用法：
    python tools/parse_pcb.py <pcb路径> -o Assets/SolderSight/data/board.json
        [--side F.Cu|B.Cu] [--ts-out Assets/SolderSight/data/board_data.ts]

说明：
- 板框取自 Edge.Cuts 图层所有图元的轴对齐包围盒，不再写死板边长。
- 仅保留所选板面的 footprint，不输出任何网络名。
- 焊盘绝对坐标 = footprint.at + Rot(footprint.rot) · pad.at，再按板面换算：
    F.Cu：u = (x - x_min) / width_mm（不镜像）
    B.Cu：u = (x_max - x) / width_mm（水平镜像）
    v = (y - y_min) / height_mm
- 显示角度：F.Cu 为 rot mod 360，B.Cu 为 (180 - rot) mod 360。
- 退出码：1 = 文件缺失/解析失败/无 Edge.Cuts；2 = --side 取值非法。
"""

import argparse
import json
import math
import os
import sys
from decimal import ROUND_HALF_DOWN, ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

# ---------------------------------------------------------------------------
# 常量
# ---------------------------------------------------------------------------

SCHEMA_VERSION = 2
SIDES = ("F.Cu", "B.Cu")
DEFAULT_SIDE = "B.Cu"

# 板框尺寸合理范围（毫米），超出时仅警告
MIN_BOARD_MM = 1.0
MAX_BOARD_MM = 500.0
# 类型 -> 焊接分组（设计文档表格，小件优先）
TYPE_TO_GROUP: Dict[str, int] = {
    "res_0402": 1,
    "res_0603": 1,
    "res_0805": 1,
    "res_1206": 1,
    "cap": 2,
    "cap_1206": 2,
    "diode_esd": 3,
    "ic": 4,
    "ic_soic": 4,
    "ic_qfn": 4,
    "transistor": 5,
    "sot23_5": 5,
    "connector": 6,
    "testpoint": 7,
    "cap_electrolytic": 8,
    "through_hole": 8,
    "other": 9,
}

# 有极性的类型
POLAR_TYPES = ("diode_esd", "ic", "transistor")

# 焊盘坐标允许的越界容差（归一化单位）
UV_TOLERANCE = 0.02


# ---------------------------------------------------------------------------
# S 表达式解析
# ---------------------------------------------------------------------------

class ParseError(Exception):
    """S 表达式解析失败。"""


class Sym(str):
    """区分符号（未加引号的 token）与字符串（加引号）。"""


def tokenize_parse(text: str) -> List[Any]:
    """把 S 表达式文本解析为嵌套列表。

    字符串（带引号）解析为 str，符号/数字解析为 Sym。
    使用显式栈，避免深层嵌套时触发递归上限。
    """
    stack: List[List[Any]] = []
    root: List[Any] = []
    cur: List[Any] = root
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch in " \t\r\n":
            i += 1
        elif ch == "(":
            new: List[Any] = []
            cur.append(new)
            stack.append(cur)
            cur = new
            i += 1
        elif ch == ")":
            if not stack:
                raise ParseError("括号不匹配：多余的 ')'（位置 %d）" % i)
            cur = stack.pop()
            i += 1
        elif ch == '"':
            # 带引号字符串，处理转义
            i += 1
            buf: List[str] = []
            while i < n and text[i] != '"':
                if text[i] == "\\" and i + 1 < n:
                    nxt = text[i + 1]
                    buf.append({"n": "\n", "t": "\t"}.get(nxt, nxt))
                    i += 2
                else:
                    buf.append(text[i])
                    i += 1
            if i >= n:
                raise ParseError("字符串未闭合")
            i += 1  # 跳过结尾引号
            cur.append("".join(buf))
        else:
            j = i
            while j < n and text[j] not in " \t\r\n()":
                j += 1
            cur.append(Sym(text[i:j]))
            i = j
    if stack:
        raise ParseError("括号不匹配：缺少 ')'")
    if not root:
        raise ParseError("文件内容为空")
    return root


# ---------------------------------------------------------------------------
# S 表达式辅助查询
# ---------------------------------------------------------------------------

def head(node: Any) -> Optional[str]:
    """返回列表节点的头符号，非列表或空列表返回 None。"""
    if isinstance(node, list) and node and isinstance(node[0], str):
        return str(node[0])
    return None


def children(node: List[Any], name: str) -> List[List[Any]]:
    """返回 node 的所有头符号为 name 的子列表。"""
    return [c for c in node[1:] if head(c) == name]


def child(node: List[Any], name: str) -> Optional[List[Any]]:
    """返回 node 的第一个头符号为 name 的子列表。"""
    for c in node[1:]:
        if head(c) == name:
            return c
    return None


def to_float(v: Any) -> float:
    return float(str(v))


def get_at(node: List[Any]) -> Tuple[float, float, float]:
    """读取节点的 (at x y [rot])，缺失时返回 (0, 0, 0)。"""
    at = child(node, "at")
    if at is None or len(at) < 3:
        return 0.0, 0.0, 0.0
    x = to_float(at[1])
    y = to_float(at[2])
    rot = to_float(at[3]) if len(at) > 3 else 0.0
    return x, y, rot


def get_property(fp: List[Any], key: str) -> str:
    """读取 footprint 的 (property "key" "value")。"""
    for p in children(fp, "property"):
        if len(p) >= 3 and p[1] == key:
            return str(p[2])
    return ""


# ---------------------------------------------------------------------------
# 类型归类
# ---------------------------------------------------------------------------

def classify(ref: str, footprint: str, descr: str, value: str,
             through_hole: bool = False) -> str:
    """按设计文档规则表归类元件类型（顺序即优先级），无法识别时返回 "other"。

    文本 = 封装名 + 描述 + 数值（不区分大小写）；through_hole 为 KiCad (attr through_hole) 标记。
    """
    text = ("%s %s %s" % (footprint, descr, value)).lower()
    prefix = ""
    for c in ref:
        if c.isalpha():
            prefix += c
        else:
            break
    prefix = prefix.upper()

    def has(*keys: str) -> bool:
        return any(k in text for k in keys)

    # 1 测试点
    if prefix == "TP" or has("testpoint", "test point"):
        return "testpoint"
    # 2 通孔
    if through_hole or has("tht", "dip", "pinheader"):
        return "through_hole"
    # 3 电阻
    if prefix == "R" or has("resistor"):
        if has("0402"):
            return "res_0402"
        if has("0805"):
            return "res_0805"
        if has("1206"):
            return "res_1206"
        return "res_0603"
    # 4 电容
    if prefix == "C" or has("capacitor"):
        if has("cp_", "elec", "electrolytic"):
            return "cap_electrolytic"
        if has("1206"):
            return "cap_1206"
        return "cap"
    # 5 二极管 / ESD
    if prefix == "D" or has("diode", "esd"):
        return "diode_esd"
    # 6 SOT-23-5 / SOT-23-6
    if has("sot-23-5", "sot-23-6"):
        return "sot23_5"
    # 7 三极管
    if prefix == "Q" or has("transistor", "sot-23"):
        return "transistor"
    # 8 连接器（含 TF 卡座、FPC）
    if prefix == "J" or has("connector", "fpc", "tf-", "tf_", "card", "micro sd"):
        return "connector"
    # 9 QFN / DFN / LGA
    if has("qfn", "dfn", "lga"):
        return "ic_qfn"
    # 10 SOIC / SOP / ESOP / TSSOP
    if has("soic", "sop", "esop", "tssop"):
        return "ic_soic"
    # 11 其余 U 前缀
    if prefix == "U":
        return "ic"
    # 12 无法归类
    return "other"

# ---------------------------------------------------------------------------
# 坐标换算
# ---------------------------------------------------------------------------

class Frame(NamedTuple):
    """板框（毫米），由 Edge.Cuts 包围盒得到。"""
    x_min: float
    x_max: float
    y_min: float
    y_max: float

    @property
    def width(self) -> float:
        return self.x_max - self.x_min

    @property
    def height(self) -> float:
        return self.y_max - self.y_min


class NoEdgeCutsError(ParseError):
    """PCB 中没有任何 Edge.Cuts 图元。"""


def check_side(side: str) -> str:
    if side not in SIDES:
        raise ValueError("--side 取值必须是 %s，实际为 %r" % (" 或 ".join(SIDES), side))
    return side


def to_uv(x: float, y: float, frame: Frame, side: str = DEFAULT_SIDE) -> Tuple[float, float]:
    """KiCad 绝对坐标 -> 所选板面俯视图的板面 UV（B.Cu 做水平镜像）。"""
    v = (y - frame.y_min) / frame.height
    if side == "F.Cu":
        u = (x - frame.x_min) / frame.width
    else:
        u = (frame.x_max - x) / frame.width
    return u, v


def from_uv(u: float, v: float, frame: Frame, side: str = DEFAULT_SIDE) -> Tuple[float, float]:
    """to_uv 的反变换（供测试使用）。"""
    y = frame.y_min + v * frame.height
    if side == "F.Cu":
        x = frame.x_min + u * frame.width
    else:
        x = frame.x_max - u * frame.width
    return x, y


def rotate(px: float, py: float, rot_deg: float) -> Tuple[float, float]:
    """把 footprint 局部坐标 (px, py) 按 footprint 旋转角换算到板坐标偏移。

    KiCad 的 Y 轴向下，旋转角为逆时针（屏幕视觉），
    因此偏移 = (px*cos + py*sin, -px*sin + py*cos)。
    """
    a = math.radians(rot_deg)
    c, s = math.cos(a), math.sin(a)
    return px * c + py * s, -px * s + py * c


def view_rotation(rot: float, side: str = DEFAULT_SIDE) -> float:
    """显示角度：F.Cu 为 rot mod 360，B.Cu 为 (180 - rot) mod 360。"""
    if side == "F.Cu":
        return rot % 360.0
    return (180.0 - rot) % 360.0


# ---------------------------------------------------------------------------
# 板框（Edge.Cuts 包围盒）
# ---------------------------------------------------------------------------

def _xy(node: Optional[List[Any]]) -> Optional[Tuple[float, float]]:
    """读取形如 (tag x y) 的节点坐标。"""
    if node is None or len(node) < 3:
        return None
    return to_float(node[1]), to_float(node[2])


def _arc_points(start: Tuple[float, float], mid: Tuple[float, float],
                end: Tuple[float, float]) -> List[Tuple[float, float]]:
    """三点圆弧的包围点：起点、终点，加上弧段跨越的 0/90/180/270 度极值点。

    三点共线时退化为直线段（只返回起点与终点）。
    """
    pts = [start, end]
    ax, ay = start
    bx, by = mid
    cx, cy = end
    d = 2.0 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
    if abs(d) < 1e-12:
        pts.append(mid)
        return pts
    a2, b2, c2 = ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy
    ox = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d
    oy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d
    r = math.hypot(ax - ox, ay - oy)
    tau = 2.0 * math.pi
    a_s = math.atan2(ay - oy, ax - ox)
    a_m = math.atan2(by - oy, bx - ox)
    a_e = math.atan2(cy - oy, cx - ox)
    # 以 start 为基准，判断 start -> end 的方向：mid 落在正向（逆时针，数学角）扫过区间内则为正向
    ccw_mid = (a_m - a_s) % tau
    ccw_end = (a_e - a_s) % tau
    if ccw_mid <= ccw_end:
        sweep_start, sweep = a_s, ccw_end
    else:
        sweep_start, sweep = a_e, (a_s - a_e) % tau
    for k in range(4):
        ang = k * math.pi / 2.0
        if (ang - sweep_start) % tau <= sweep:
            pts.append((ox + r * math.cos(ang), oy + r * math.sin(ang)))
    return pts


def _legacy_arc_points(center: Tuple[float, float], end: Tuple[float, float],
                       angle_deg: float) -> List[Tuple[float, float]]:
    """旧版 gr_arc（start=圆心，end=弧起点，angle=扫过角度）的包围点。"""
    ox, oy = center
    r = math.hypot(end[0] - ox, end[1] - oy)
    a0 = math.atan2(end[1] - oy, end[0] - ox)
    a1 = a0 + math.radians(angle_deg)
    pts = [end, (ox + r * math.cos(a1), oy + r * math.sin(a1))]
    lo, hi = (a0, a1) if a1 >= a0 else (a1, a0)
    tau = 2.0 * math.pi
    sweep = hi - lo
    if sweep >= tau:
        return [(ox - r, oy - r), (ox + r, oy + r)]
    for k in range(4):
        ang = k * math.pi / 2.0
        if (ang - lo) % tau <= sweep:
            pts.append((ox + r * math.cos(ang), oy + r * math.sin(ang)))
    return pts


def edge_cut_points(pcb: List[Any]) -> List[Tuple[float, float]]:
    """收集顶层 Edge.Cuts 图元（线段、矩形、圆、多边形、弧、曲线）的包围点。"""
    pts: List[Tuple[float, float]] = []
    for node in pcb[1:]:
        tag = head(node)
        if tag not in ("gr_line", "gr_rect", "gr_circle", "gr_poly", "gr_arc", "gr_curve"):
            continue
        layer = child(node, "layer")
        if layer is None or len(layer) < 2 or layer[1] != "Edge.Cuts":
            continue
        if tag in ("gr_line", "gr_rect"):
            for key in ("start", "end"):
                p = _xy(child(node, key))
                if p:
                    pts.append(p)
        elif tag == "gr_circle":
            c = _xy(child(node, "center"))
            e = _xy(child(node, "end"))
            if c and e:
                r = math.hypot(e[0] - c[0], e[1] - c[1])
                pts.extend([(c[0] - r, c[1] - r), (c[0] + r, c[1] + r)])
        elif tag in ("gr_poly", "gr_curve"):
            pts_node = child(node, "pts")
            if pts_node:
                for xy in children(pts_node, "xy"):
                    p = _xy(xy)
                    if p:
                        pts.append(p)
        elif tag == "gr_arc":
            s = _xy(child(node, "start"))
            m = _xy(child(node, "mid"))
            e = _xy(child(node, "end"))
            ang = child(node, "angle")
            if s and m and e:
                pts.extend(_arc_points(s, m, e))
            elif s and e and ang and len(ang) > 1:
                pts.extend(_legacy_arc_points(s, e, to_float(ang[1])))
            else:
                pts.extend([p for p in (s, m, e) if p])
    return pts


def compute_board_frame(pcb: List[Any]) -> Frame:
    """由 Edge.Cuts 图元计算轴对齐包围盒；没有图元时抛出 NoEdgeCutsError。

    各边界保留 4 位小数，与输出的 board 字段一致，保证坐标换算可由输出复现。
    """
    pts = edge_cut_points(pcb)
    if not pts:
        raise NoEdgeCutsError("PCB 中没有 Edge.Cuts 图元")
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return Frame(r4(min(xs)), r4(max(xs)), r4(min(ys)), r4(max(ys)))


def r4(v: float) -> float:
    """保留 4 位小数，避免 -0.0。"""
    r = round(v, 4)
    return 0.0 if r == 0 else r


# ---------------------------------------------------------------------------
# 元件构建
# ---------------------------------------------------------------------------

def build_component(fp: List[Any], frame: Frame, side: str = DEFAULT_SIDE) -> Dict[str, Any]:
    """把所选板面的 footprint 转换为输出字典。"""
    ref = get_property(fp, "Reference")
    value = get_property(fp, "Value")
    footprint = str(fp[1]) if len(fp) > 1 else ""
    descr_node = child(fp, "descr")
    descr = str(descr_node[1]) if descr_node and len(descr_node) > 1 else ""
    if not descr:
        descr = get_property(fp, "Description")

    attr = child(fp, "attr")
    is_tht = bool(attr and "through_hole" in [str(a) for a in attr[1:]])
    ctype = classify(ref, footprint, descr, value, is_tht)
    fx, fy, frot = get_at(fp)
    cu, cv = to_uv(fx, fy, frame, side)

    pads: List[Dict[str, Any]] = []
    for pad in children(fp, "pad"):
        if len(pad) < 2:
            continue
        pid = str(pad[1])
        px, py, _prot = get_at(pad)
        dx, dy = rotate(px, py, frot)
        u, v = to_uv(fx + dx, fy + dy, frame, side)
        size = child(pad, "size")
        w = to_float(size[1]) if size and len(size) > 1 else 0.0
        h = to_float(size[2]) if size and len(size) > 2 else w
        # 焊盘尺寸按 footprint 旋转交换宽高（90/270 度时）
        if int(round(frot)) % 180 == 90:
            w, h = h, w
        pads.append({
            "id": pid,
            "u": r4(u),
            "v": r4(v),
            "w_mm": r4(w),
            "h_mm": r4(h),
        })

    comp: Dict[str, Any] = {
        "ref": ref,
        "value": value,
        "footprint": footprint,
        "type": ctype,
        "group": TYPE_TO_GROUP.get(ctype or "", 0),
        "center": {"u": r4(cu), "v": r4(cv)},
        "rotation": r4(view_rotation(frot, side)),
        "pads": pads,
    }

    # 极性：仅有极性元件输出，以 1 号焊盘作为 pin1
    if ctype in POLAR_TYPES and pads:
        pin1 = next((p for p in pads if p["id"] == "1"), pads[0])
        comp["polarity"] = {
            "pin1": {"u": pin1["u"], "v": pin1["v"]},
            "direction": "pin1 位于 (%.3f, %.3f)，指向元件中心 (%.3f, %.3f)" % (
                pin1["u"], pin1["v"], comp["center"]["u"], comp["center"]["v"]),
        }
    return comp


def natural_key(ref: str) -> Tuple[str, int]:
    """位号自然排序：R2 < R10。"""
    prefix = ""
    num = ""
    for c in ref:
        if c.isdigit():
            num += c
        elif not num:
            prefix += c
    return prefix, int(num) if num else 0


def parse_board(text: str, side: str = DEFAULT_SIDE) -> Dict[str, Any]:
    """解析 PCB 文本，返回所选板面 board.json 对应的字典。

    异常：ValueError（side 非法）、NoEdgeCutsError / ParseError（文件内容问题）。
    """
    check_side(side)
    root = tokenize_parse(text)
    pcb = root[0]
    if head(pcb) != "kicad_pcb":
        raise ParseError("根节点不是 kicad_pcb")

    frame = compute_board_frame(pcb)
    if frame.width <= 0 or frame.height <= 0:
        raise ParseError("Edge.Cuts 包围盒宽或高为 0（宽 %.4f，高 %.4f）" % (frame.width, frame.height))

    components: List[Dict[str, Any]] = []
    for fp in children(pcb, "footprint"):
        layer = child(fp, "layer")
        if layer is None or len(layer) < 2 or layer[1] != side:
            continue  # 丢弃另一板面的元件
        components.append(build_component(fp, frame, side))

    components.sort(key=lambda c: (c["group"], natural_key(c["ref"]), c["ref"]))
    data: Dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "board_id": "",
        "component_count": len(components),
        "side": side,
        "board": {
            "width_mm": r4(frame.width),
            "height_mm": r4(frame.height),
            "x_min": r4(frame.x_min),
            "x_max": r4(frame.x_max),
            "y_min": r4(frame.y_min),
            "y_max": r4(frame.y_max),
        },
        "components": components,
    }
    data["board_id"] = compute_board_id(data)
    return data


# ---------------------------------------------------------------------------
# Board_Id（FNV-1a 32 位）
# ---------------------------------------------------------------------------

def fixed(x: float, digits: int) -> str:
    """按十进制精确值保留 digits 位小数，平局规则与 JavaScript toFixed 一致。

    toFixed 在恰好平局时取较大的 n：正数为远离 0，负数为靠近 0。
    """
    rounding = ROUND_HALF_UP if x >= 0 else ROUND_HALF_DOWN
    return str(Decimal(x).quantize(Decimal(1).scaleb(-digits), rounding=rounding))


def board_id_canonical(data: Dict[str, Any]) -> str:
    """规范化字符串：side|W|H|各元件（按位号自然序），元件内焊盘按 id 排序。

    元件格式：ref:id@u,v;id@u,v；元件之间用 |；宽高保留 2 位，u、v 保留 3 位。
    """
    b = data["board"]
    parts = [data["side"], fixed(b["width_mm"], 2), fixed(b["height_mm"], 2)]
    for c in sorted(data["components"], key=lambda c: (natural_key(c["ref"]), c["ref"])):
        pads = sorted(
            ("%s@%s,%s" % (p["id"], fixed(p["u"], 3), fixed(p["v"], 3)) for p in c["pads"]),
        )
        parts.append("%s:%s" % (c["ref"], ";".join(pads)))
    return "|".join(parts)


def fnv1a32(text: str) -> str:
    """对 UTF-8 字节做 FNV-1a 32 位哈希，返回 8 位小写十六进制。"""
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return "%08x" % h


def compute_board_id(data: Dict[str, Any]) -> str:
    return fnv1a32(board_id_canonical(data))


# ---------------------------------------------------------------------------
# 统计与校验
# ---------------------------------------------------------------------------

def count_types(components: List[Dict[str, Any]]) -> Dict[str, int]:
    """统计各类型数量（未识别类型记为 unknown）。"""
    counts: Dict[str, int] = {}
    for c in components:
        key = c["type"] or "unknown"
        counts[key] = counts.get(key, 0) + 1
    return counts


def collect_warnings(data: Dict[str, Any]) -> List[str]:
    """生成警告信息：无元件、板框尺寸异常、未识别类型、坐标越界。"""
    warnings: List[str] = []
    comps = data["components"]

    if not comps:
        warnings.append("未找到所选板面的元件")

    b = data["board"]
    w, h = b["width_mm"], b["height_mm"]
    if not (MIN_BOARD_MM <= w <= MAX_BOARD_MM) or not (MIN_BOARD_MM <= h <= MAX_BOARD_MM):
        warnings.append("板框尺寸异常：宽 %.4f mm，高 %.4f mm（合理范围 %g~%g mm）" % (
            w, h, MIN_BOARD_MM, MAX_BOARD_MM))

    unknown = [c["ref"] for c in comps if not c["type"] or c["type"] == "other"]
    if unknown:
        warnings.append("以下元件无法归类，已归为 other：%s" % ", ".join(unknown))

    lo, hi = -UV_TOLERANCE, 1 + UV_TOLERANCE
    for c in comps:
        for p in c["pads"]:
            if not (lo <= p["u"] <= hi and lo <= p["v"] <= hi):
                warnings.append("元件 %s 焊盘 %s 超出板面范围 (u=%.4f, v=%.4f)" % (
                    c["ref"], p["id"], p["u"], p["v"]))
    return warnings


# ---------------------------------------------------------------------------
# 输出
# ---------------------------------------------------------------------------

TS_HEADER = ("// 由 tools/parse_pcb.py 生成的后备数据模块"
             "（data/board.json 加载失败时使用），请勿手工修改\n"
             "import { Board } from '../logic/types';\n")


def render_ts(data: Dict[str, Any]) -> str:
    """生成与 board.json 同内容的 TypeScript 模块文本。"""
    body = json.dumps(data, ensure_ascii=False, indent=2)
    return "%sexport const boardData: Board = %s;\n\nexport default boardData;\n" % (TS_HEADER, body)


def write_text(path: str, content: str) -> None:
    out_dir = os.path.dirname(path)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(content)


# ---------------------------------------------------------------------------
# 命令行入口
# ---------------------------------------------------------------------------

def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="解析 KiCad PCB，输出所选板面元件的 board.json")
    ap.add_argument("pcb", help="KiCad .kicad_pcb 文件路径")
    ap.add_argument("-o", "--output", default="Assets/SolderSight/data/board.json", help="输出 JSON 路径")
    ap.add_argument("--side", choices=SIDES, default=DEFAULT_SIDE,
                    help="导出的板面，F.Cu（正面）或 B.Cu（背面），缺省 B.Cu")
    ap.add_argument("--ts-out", default=None, help="可选：同时输出同内容的 board_data.ts 路径")
    args = ap.parse_args(argv)  # 非法 --side 由 argparse 输出允许取值并以退出码 2 结束

    pcb_path = os.path.abspath(args.pcb)
    if not os.path.isfile(pcb_path):
        sys.stderr.write("错误：PCB 文件不存在：%s\n" % pcb_path)
        return 1

    try:
        with open(pcb_path, "r", encoding="utf-8") as f:
            text = f.read()
        data = parse_board(text, args.side)
    except NoEdgeCutsError:
        sys.stderr.write("错误：PCB 文件 %s 不含任何 Edge.Cuts 图元，无法确定板框\n" % pcb_path)
        return 1
    except (OSError, UnicodeDecodeError, ParseError, ValueError, IndexError) as e:
        sys.stderr.write("错误：无法解析 PCB 文件 %s：%s\n" % (pcb_path, e))
        return 1

    out_path = os.path.abspath(args.output)
    try:
        write_text(out_path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
        if args.ts_out:
            ts_path = os.path.abspath(args.ts_out)
            write_text(ts_path, render_ts(data))
    except OSError as e:
        sys.stderr.write("错误：无法写入输出文件：%s\n" % e)
        return 1

    comps = data["components"]
    counts = count_types(comps)
    b = data["board"]
    print("已输出 %s" % out_path)
    if args.ts_out:
        print("已输出 %s" % os.path.abspath(args.ts_out))
    print("板框：宽 %.4f mm，高 %.4f mm（X %.4f~%.4f，Y %.4f~%.4f）" % (
        b["width_mm"], b["height_mm"], b["x_min"], b["x_max"], b["y_min"], b["y_max"]))
    print("板面：%s，元件共 %d 个，board_id=%s" % (data["side"], len(comps), data["board_id"]))
    print("各类型数量统计：")
    for t, n in sorted(counts.items()):
        print("  %-12s %d" % (t, n))

    for w in collect_warnings(data):
        print("警告：%s" % w)
    return 0


if __name__ == "__main__":
    sys.exit(main())