# -*- coding: utf-8 -*-
"""属性测试：Parser 只输出背面元件。

Feature: soldersight-ar-assistant, Property 1: Parser 只输出背面元件
**Validates: Requirements 2.1, 2.7**
"""

import os
import sys

from hypothesis import given, settings, strategies as st

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from parse_pcb import parse_board  # noqa: E402

# 合成板框（Edge.Cuts 矩形），第二版 Parser 缺少它会退出码 1
EDGE_CUTS = '(gr_rect (start 0 0) (end 100 80) (layer "Edge.Cuts"))'

PREFIXES = ["R", "C", "D", "U", "Q", "J", "TP"]
LAYERS = ["F.Cu", "B.Cu"]

coord = st.floats(min_value=-100, max_value=300, allow_nan=False, allow_infinity=False).map(
    lambda f: "%.3f" % f
)
rotation = st.sampled_from(["0", "90", "180", "270", "45"])


@st.composite
def footprint_spec(draw):
    """生成单个 footprint 的描述：(前缀, 层, x, y, 旋转, 焊盘列表)。"""
    prefix = draw(st.sampled_from(PREFIXES))
    layer = draw(st.sampled_from(LAYERS))
    x, y, rot = draw(coord), draw(coord), draw(rotation)
    pads = draw(st.lists(st.tuples(coord, coord), min_size=0, max_size=4))
    return prefix, layer, x, y, rot, pads


def render_footprint(ref, prefix, layer, x, y, rot, pads):
    pad_text = "".join(
        '(pad "%d" smd rect (at %s %s) (size 0.8 0.9) (layers "%s"))\n' % (i + 1, px, py, layer)
        for i, (px, py) in enumerate(pads)
    )
    return (
        '(footprint "Lib:%s_Test"\n'
        '(layer "%s")\n'
        "(at %s %s %s)\n"
        '(property "Reference" "%s")\n'
        '(property "Value" "val")\n'
        "%s)\n" % (prefix, layer, x, y, rot, ref, pad_text)
    )


def build_pcb(specs):
    """按序号生成唯一位号，拼装合成 PCB 文本，返回 (文本, B.Cu 位号集合, 全部位号集合)。"""
    # 第二版 Parser 要求必须有 Edge.Cuts 板框，合成 PCB 补一个矩形板框
    parts = ['(kicad_pcb (version 20240108) (generator "test")\n' + EDGE_CUTS + "\n"]
    back, all_refs = set(), set()
    for i, (prefix, layer, x, y, rot, pads) in enumerate(specs, start=1):
        ref = "%s%d" % (prefix, i)
        all_refs.add(ref)
        if layer == "B.Cu":
            back.add(ref)
        parts.append(render_footprint(ref, prefix, layer, x, y, rot, pads))
        # 掺入非 footprint 噪声节点，Parser 必须忽略
        parts.append('(segment (start 0 0) (end 1 1) (width 0.2) (layer "B.Cu"))\n')
    parts.append(")\n")
    return "".join(parts), back, all_refs


@settings(max_examples=200, deadline=None)
@given(st.lists(footprint_spec(), min_size=0, max_size=30))
def test_parser_outputs_only_back_components(specs):
    """输出元件集合恰好等于输入中 B.Cu 元件集合，且不含任何正面元件。"""
    text, back_refs, all_refs = build_pcb(specs)
    data = parse_board(text)

    out_refs = [c["ref"] for c in data["components"]]
    # 无重复输出
    assert len(out_refs) == len(set(out_refs))
    # 集合恰好等于 B.Cu 元件集合
    assert set(out_refs) == back_refs
    # 不含正面元件
    assert not (set(out_refs) & (all_refs - back_refs))
    assert data["side"] == "B.Cu"


def test_front_only_board_outputs_nothing():
    """全部为正面元件时输出为空。"""
    text, _, _ = build_pcb([("R", "F.Cu", "10.000", "10.000", "0", [("0", "0")])] * 3)
    assert parse_board(text)["components"] == []
