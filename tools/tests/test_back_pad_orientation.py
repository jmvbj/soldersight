# -*- coding: utf-8 -*-
"""背面（B.Cu）非对称元件焊盘方向回归测试（任务 6.9）。

KiCad 对 B.Cu footprint 存储的焊盘局部坐标已是翻面后的坐标，
板上绝对位置 = footprint.at + Rot(footprint.rot) · pad.at，Parser 不需要额外镜像。
真实 PCB 依据：U13 的 B.Cu 走线端点与按此公式算出的焊盘中心重合。

Validates: Requirements 2.5, 3.6, 3.7, 3.8
"""

import os
import sys

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import parse_pcb  # noqa: E402

PCB_PATH = os.environ.get(
    "SOLDERSIGHT_PCB",
    os.path.join(os.path.dirname(ROOT), "esp.kicad_pcb"),
)


# 合成板框：第二版 Parser 要求 Edge.Cuts；与第一版真实板框一致，且包含测试用坐标 (220, 100)
FRAME = parse_pcb.Frame(192.7, 242.7, 77.8, 127.8)
EDGE_CUTS = (
    '(gr_rect (start %s %s) (end %s %s) (layer "Edge.Cuts"))'
    % (FRAME.x_min, FRAME.y_min, FRAME.x_max, FRAME.y_max)
)


def _board(ref, prefix_fp, fx, fy, rot, pads):
    """构造只含一个 B.Cu footprint 的最小 PCB 文本并解析。"""
    pad_txt = "".join(
        '(pad "%s" smd rect (at %s %s %s) (size 0.8 1.5))' % (pid, px, py, rot)
        for pid, px, py in pads
    )
    text = (
        '(kicad_pcb %s (footprint "%s" (layer "B.Cu") (at %s %s %s) '
        '(property "Reference" "%s") (property "Value" "x") %s))'
        % (EDGE_CUTS, prefix_fp, fx, fy, rot, ref, pad_txt)
    )
    return parse_pcb.parse_board(text)["components"][0]


def _abs_xy(pad):
    return parse_pcb.from_uv(pad["u"], pad["v"], FRAME, "B.Cu")


@pytest.mark.parametrize("rot,local,expected", [
    (0, (-0.825, 0.0), (-0.825, 0.0)),
    (180, (-1.65, 0.0), (1.65, 0.0)),
    (90, (-1.2, 0.0), (0.0, 1.2)),
    (-90, (3.2, -1.55), (1.55, 3.2)),
    (-90, (-0.9375, 0.95), (-0.95, -0.9375)),
])
def test_synthetic_back_pad_offset(rot, local, expected):
    comp = _board("Q9", "Package_TO_SOT_SMD:SOT-23", 220.0, 100.0, rot,
                  [("1", local[0], local[1])])
    x, y = _abs_xy(comp["pads"][0])
    assert x == pytest.approx(220.0 + expected[0], abs=5e-3)
    assert y == pytest.approx(100.0 + expected[1], abs=5e-3)


def test_synthetic_back_pad_is_mirrored_only_by_to_uv():
    """footprint 在 x 轴正方向偏移的焊盘，u 必须更小（背面视图左右镜像）。"""
    comp = _board("R9", "R_0603", 220.0, 100.0, 0, [("1", -0.8, 0), ("2", 0.8, 0)])
    p1, p2 = comp["pads"]
    assert p1["u"] > p2["u"]
    assert p1["v"] == pytest.approx(p2["v"])


@pytest.mark.skipif(not os.path.isfile(PCB_PATH), reason="本地不存在真实 esp.kicad_pcb")
def test_u13_pads_match_copper_track_endpoints():
    """U13 焊盘中心应落在真实 B.Cu 走线端点上（证明焊盘位置正确，非 3D 模型位置）。"""
    with open(PCB_PATH, "r", encoding="utf-8") as f:
        text = f.read()
    pcb = parse_pcb.tokenize_parse(text)[0]
    ends = []
    for s in parse_pcb.children(pcb, "segment"):
        if parse_pcb.child(s, "layer")[1] != "B.Cu":
            continue
        for k in ("start", "end"):
            a = parse_pcb.child(s, k)
            ends.append((float(a[1]), float(a[2])))
    comp = next(c for c in parse_pcb.parse_board(text)["components"] if c["ref"] == "U13")
    p = {q["id"]: q for q in comp["pads"]}
    x1, y1 = _abs_xy(p["1"])
    assert x1 == pytest.approx(237.9, abs=0.01) and y1 == pytest.approx(98.4, abs=0.01)
    hits = 0
    for pid in "12345678":
        x, y = _abs_xy(p[pid])
        if any(abs(ex - x) < 0.8 and abs(ey - y) < 0.1 for ex, ey in ends):
            hits += 1
    assert hits >= 5

