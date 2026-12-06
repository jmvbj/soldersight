#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SolderSight Parser：把 KiCad 的 .kicad_pcb 转换为仅含背面（B.Cu）元件的 board.json。

用法：
    python tools/parse_pcb.py <pcb路径> -o Assets/SolderSight/data/board.json

说明：
- 仅保留 layer == "B.Cu" 的 footprint，不输出任何网络名。
- 焊盘绝对坐标 = footprint.at + Rot(footprint.rot) · pad.at，再做背面镜像换算：
    u = (242.7 - x) / 50
    v = (y - 77.8) / 50
- 旋转角度按 (180 - rot) mod 360 调整。
"""

import argparse
import json
import math
import os
import sys
from typing import Any, Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# 常量
# ---------------------------------------------------------------------------

# 板框（毫米）
X_MIN = 192.7
X_MAX = 242.7
# 实际 Edge.Cuts 板框 Y 为 77.8~127.8（经贴图对照验证，原文档 76.7 有 1.1mm 偏差）
Y_MIN = 77.8
Y_MAX = 127.8
BOARD_SIZE_MM = 50.0

# 期望的元件总数与各类型数量（需求 2.4）
# 注意：需求文档写"12 个电阻"，但与总数 24 相加为 25，矛盾；
# 真实文件中背面电阻为 11 个（11+6+1+1+1+1+3=24），故以 11 为期望值。
EXPECTED_TOTAL = 24
EXPECTED_TYPE_COUNTS: Dict[str, int] = {
    "res_0603": 11,
    "cap": 6,
    "diode_esd": 1,
    "ic": 1,
    "transistor": 1,
    "connector": 1,
    "testpoint": 3,
}

# 类型 -> 焊接分组（设计文档表格，小件优先）
TYPE_TO_GROUP: Dict[str, int] = {
    "res_0603": 1,
    "cap": 2,
    "diode_esd": 3,
    "ic": 4,
    "transistor": 5,
    "connector": 6,
    "testpoint": 7,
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

def classify(ref: str, footprint: str, descr: str, value: str) -> Optional[str]:
    """按位号前缀与描述归类元件类型，无法识别时返回 None。"""
    text = ("%s %s %s" % (footprint, descr, value)).lower()
    prefix = ""
    for c in ref:
        if c.isalpha():
            prefix += c
        else:
            break
    prefix = prefix.upper()

    if prefix == "TP" or "testpoint" in text or "test point" in text:
        return "testpoint"
    if prefix == "R" or "resistor" in text:
        return "res_0603"
    if prefix == "C" or "capacitor" in text:
        return "cap"
    if prefix == "D" or "diode" in text or "esd" in text:
        return "diode_esd"
    if prefix == "Q" or "transistor" in text or "sot-23" in text:
        return "transistor"
    # U 前缀：TF 卡座/FPC 连接器归为 connector，其余归为 ic
    if prefix == "J" or "connector" in text or "fpc" in text or "tf-" in text \
            or "tf_" in text or "card" in text or "micro sd" in text:
        return "connector"
    if prefix == "U" or "lga" in text or "qfn" in text:
        return "ic"
    return None


# ---------------------------------------------------------------------------
# 坐标换算
# ---------------------------------------------------------------------------

def to_uv(x: float, y: float) -> Tuple[float, float]:
    """KiCad 绝对坐标 -> 背面俯视图板面 UV。"""
    u = (X_MAX - x) / BOARD_SIZE_MM
    v = (y - Y_MIN) / BOARD_SIZE_MM
    return u, v


def from_uv(u: float, v: float) -> Tuple[float, float]:
    """to_uv 的反变换（供测试使用）。"""
    return X_MAX - u * BOARD_SIZE_MM, Y_MIN + v * BOARD_SIZE_MM


def rotate(px: float, py: float, rot_deg: float) -> Tuple[float, float]:
    """把 footprint 局部坐标 (px, py) 按 footprint 旋转角换算到板坐标偏移。

    KiCad 的 Y 轴向下，旋转角为逆时针（屏幕视觉），
    因此偏移 = (px*cos + py*sin, -px*sin + py*cos)。
    """
    a = math.radians(rot_deg)
    c, s = math.cos(a), math.sin(a)
    return px * c + py * s, -px * s + py * c


def view_rotation(rot: float) -> float:
    """背面显示角度 (180 - rot) mod 360。"""
    return (180.0 - rot) % 360.0


def r4(v: float) -> float:
    """保留 4 位小数，避免 -0.0。"""
    r = round(v, 4)
    return 0.0 if r == 0 else r


# ---------------------------------------------------------------------------
# 元件构建
# ---------------------------------------------------------------------------

def build_component(fp: List[Any]) -> Dict[str, Any]:
    """把 B.Cu footprint 转换为输出字典。"""
    ref = get_property(fp, "Reference")
    value = get_property(fp, "Value")
    footprint = str(fp[1]) if len(fp) > 1 else ""
    descr_node = child(fp, "descr")
    descr = str(descr_node[1]) if descr_node and len(descr_node) > 1 else ""
    if not descr:
        descr = get_property(fp, "Description")

    ctype = classify(ref, footprint, descr, value)
    fx, fy, frot = get_at(fp)
    cu, cv = to_uv(fx, fy)

    pads: List[Dict[str, Any]] = []
    for pad in children(fp, "pad"):
        if len(pad) < 2:
            continue
        pid = str(pad[1])
        px, py, _prot = get_at(pad)
        dx, dy = rotate(px, py, frot)
        u, v = to_uv(fx + dx, fy + dy)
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
        "rotation": r4(view_rotation(frot)),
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


def parse_board(text: str) -> Dict[str, Any]:
    """解析 PCB 文本，返回 board.json 对应的字典。"""
    root = tokenize_parse(text)
    pcb = root[0]
    if head(pcb) != "kicad_pcb":
        raise ParseError("根节点不是 kicad_pcb")

    components: List[Dict[str, Any]] = []
    for fp in children(pcb, "footprint"):
        layer = child(fp, "layer")
        if layer is None or len(layer) < 2 or layer[1] != "B.Cu":
            continue  # 丢弃正面元件
        components.append(build_component(fp))

    components.sort(key=lambda c: (c["group"], natural_key(c["ref"])))
    return {
        "board": {
            "width_mm": BOARD_SIZE_MM,
            "height_mm": BOARD_SIZE_MM,
            "x_min": X_MIN,
            "x_max": X_MAX,
            "y_min": Y_MIN,
            "y_max": Y_MAX,
        },
        "side": "B.Cu",
        "components": components,
    }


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
    """生成警告信息：元件总数、类型数量、坐标越界、未识别类型。"""
    warnings: List[str] = []
    comps = data["components"]
    counts = count_types(comps)

    if len(comps) != EXPECTED_TOTAL:
        warnings.append("元件总数为 %d，期望 %d" % (len(comps), EXPECTED_TOTAL))
    for t, exp in EXPECTED_TYPE_COUNTS.items():
        got = counts.get(t, 0)
        if got != exp:
            warnings.append("类型 %s 数量为 %d，期望 %d" % (t, got, exp))
    for t, got in counts.items():
        if t not in EXPECTED_TYPE_COUNTS:
            warnings.append("出现未预期的类型 %s（%d 个）" % (t, got))

    lo, hi = -UV_TOLERANCE, 1 + UV_TOLERANCE
    for c in comps:
        for p in c["pads"]:
            if not (lo <= p["u"] <= hi and lo <= p["v"] <= hi):
                warnings.append("元件 %s 焊盘 %s 超出板面范围 (u=%.4f, v=%.4f)" % (
                    c["ref"], p["id"], p["u"], p["v"]))
    return warnings


# ---------------------------------------------------------------------------
# 命令行入口
# ---------------------------------------------------------------------------

def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="解析 KiCad PCB，输出仅含背面元件的 board.json")
    ap.add_argument("pcb", help="KiCad .kicad_pcb 文件路径")
    ap.add_argument("-o", "--output", default="Assets/SolderSight/data/board.json", help="输出 JSON 路径")
    args = ap.parse_args(argv)

    pcb_path = os.path.abspath(args.pcb)
    if not os.path.isfile(pcb_path):
        sys.stderr.write("错误：PCB 文件不存在：%s\n" % pcb_path)
        return 1

    try:
        with open(pcb_path, "r", encoding="utf-8") as f:
            text = f.read()
        data = parse_board(text)
    except (OSError, UnicodeDecodeError, ParseError, ValueError, IndexError) as e:
        sys.stderr.write("错误：无法解析 PCB 文件 %s：%s\n" % (pcb_path, e))
        return 1

    out_path = os.path.abspath(args.output)
    try:
        out_dir = os.path.dirname(out_path)
        if out_dir:
            os.makedirs(out_dir, exist_ok=True)
        with open(out_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.write("\n")
    except OSError as e:
        sys.stderr.write("错误：无法写入输出文件 %s：%s\n" % (out_path, e))
        return 1

    comps = data["components"]
    counts = count_types(comps)
    print("已输出 %s，背面元件共 %d 个" % (out_path, len(comps)))
    print("各类型数量统计：")
    for t, n in sorted(counts.items()):
        print("  %-12s %d" % (t, n))

    warnings = collect_warnings(data)
    for w in warnings:
        print("警告：%s" % w)
    return 0


if __name__ == "__main__":
    sys.exit(main())
