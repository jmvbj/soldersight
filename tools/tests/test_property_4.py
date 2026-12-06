# -*- coding: utf-8 -*-
"""Property 4: 元件类型统计守恒。

对任意 Board_Data，Parser 输出的各类型数量统计之和等于元件总数。

**Validates: Requirements 2.9**
"""

import os
import re
import sys

from hypothesis import given, settings, strategies as st

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import parse_pcb  # noqa: E402

# 位号前缀：覆盖所有已知类型，以及无法识别的前缀（归为 unknown）
REF_PREFIXES = ["R", "C", "D", "U", "Q", "J", "TP", "X", "LED", "SW", "FB", ""]
FOOTPRINTS = [
    "Resistor_SMD:R_0603", "Capacitor_SMD:C_0603", "Diode_SMD:D_SOD-323",
    "Package_TO_SOT_SMD:SOT-23", "Package_LGA:LGA-14", "Connector:FPC-24P",
    "TestPoint:TestPoint_Pad_D1.0mm", "Misc:Unknown", "",
]
LAYERS = ["B.Cu", "F.Cu"]
EDGE_CUTS = '(gr_rect (start -500 -500) (end 500 500) (layer "Edge.Cuts"))'

coord = st.floats(min_value=-500, max_value=500, allow_nan=False, allow_infinity=False)
rot_st = st.sampled_from([0, 90, 180, 270, 45.5])
safe_text = st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789_-", max_size=8)


@st.composite
def footprint_text(draw):
    """生成一个随机 footprint 的 S 表达式文本。"""
    layer = draw(st.sampled_from(LAYERS))
    ref = draw(st.sampled_from(REF_PREFIXES)) + str(draw(st.integers(0, 99)))
    fp_name = draw(st.sampled_from(FOOTPRINTS))
    value = draw(safe_text)
    x, y, rot = draw(coord), draw(coord), draw(rot_st)
    pad_count = draw(st.integers(0, 3))
    pads = ""
    for i in range(pad_count):
        px, py = draw(coord), draw(coord)
        pads += '(pad "%d" smd rect (at %s %s) (size 1 1))' % (i + 1, px, py)
    return (
        '(footprint "%s" (layer "%s") (at %s %s %s) '
        '(property "Reference" "%s") (property "Value" "%s") %s)'
        % (fp_name, layer, x, y, rot, ref, value, pads)
    )


@st.composite
def pcb_text(draw):
    """生成含 0~30 个随机 footprint 的 .kicad_pcb 文本。"""
    fps = draw(st.lists(footprint_text(), min_size=0, max_size=30))
    # 第二版 Parser 要求 Edge.Cuts 板框
    return "(kicad_pcb (version 20240108) %s %s)" % (EDGE_CUTS, " ".join(fps))


@settings(max_examples=200, deadline=None)
@given(pcb_text())
def test_type_counts_sum_equals_total(text):
    """各类型数量之和 == 元件总数，且与逐类型人工统计一致。"""
    data = parse_pcb.parse_board(text)
    comps = data["components"]
    counts = parse_pcb.count_types(comps)

    assert sum(counts.values()) == len(comps)
    assert all(n > 0 for n in counts.values())

    # 独立统计对照
    manual = {}
    for c in comps:
        key = c["type"] if c["type"] is not None else "unknown"
        manual[key] = manual.get(key, 0) + 1
    assert counts == manual

    # 背面元件数应等于文本中 B.Cu footprint 数
    assert len(comps) == len(re.findall(r'\(layer "B\.Cu"\)', text))


@settings(max_examples=100, deadline=None)
@given(pcb_text())
def test_cli_printed_stats_sum_equals_total(text):
    """命令行打印的各类型统计之和等于打印的元件总数。"""
    import contextlib
    import io
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        pcb = os.path.join(d, "t.kicad_pcb")
        out = os.path.join(d, "out.json")
        with open(pcb, "w", encoding="utf-8") as f:
            f.write(text)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = parse_pcb.main([pcb, "-o", out])
    assert code == 0

    lines = buf.getvalue().splitlines()
    # 第二版输出多了 "已输出"、"板框" 行，总数在 "板面：... 元件共 N 个" 行
    total = int(re.search(r"元件共 (\d+) 个", buf.getvalue()).group(1))
    start = next(i for i, ln in enumerate(lines) if ln.startswith("各类型数量统计")) + 1
    stat_sum = 0
    for ln in lines[start:]:
        if ln.startswith("警告"):
            continue
        m = re.match(r"^\s+\S+\s+(\d+)$", ln)
        if m:
            stat_sum += int(m.group(1))
    assert stat_sum == total

def test_cli_without_edge_cuts_exits_1(tmp_path):
    """无 Edge.Cuts 时退出码 1（错误路径，不属于统计守恒）。"""
    pcb = tmp_path / "t.kicad_pcb"
    pcb.write_text('(kicad_pcb (version 20240108) (footprint "X" (layer "B.Cu") '
                   '(at 1 1 0) (property "Reference" "R1") (property "Value" "1k")))',
                   encoding="utf-8")
    assert parse_pcb.main([str(pcb), "-o", str(tmp_path / "o.json")]) == 1
    assert not (tmp_path / "o.json").exists()
