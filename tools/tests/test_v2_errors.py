# -*- coding: utf-8 -*-
"""第二版 Parser 错误路径测试：无 Edge.Cuts、非法 --side、空板面、板框尺寸异常警告。

Validates: Requirements 1.5, 1.6, 2.6, 2.7
"""

import json
import os
import subprocess
import sys

TOOLS = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PARSER = os.path.join(TOOLS, "parse_pcb.py")
UTF8_ENV = {**os.environ, "PYTHONIOENCODING": "utf-8"}

FOOTPRINT_B = (
    '(footprint "R_0603" (layer "B.Cu") (at 5 5 0) '
    '(property "Reference" "R1") (property "Value" "1k") '
    '(pad "1" smd rect (at -0.8 0) (size 0.8 0.9)) '
    '(pad "2" smd rect (at 0.8 0) (size 0.8 0.9)))'
)


def edge(w, h):
    return '(gr_rect (start 0 0) (end %s %s) (layer "Edge.Cuts"))' % (w, h)


def run_cli(tmp_path, pcb_text, *extra):
    pcb = tmp_path / "t.kicad_pcb"
    pcb.write_text(pcb_text, encoding="utf-8")
    out = tmp_path / "out.json"
    r = subprocess.run(
        [sys.executable, PARSER, str(pcb), "-o", str(out), *extra],
        capture_output=True, text=True, encoding="utf-8", env=UTF8_ENV,
    )
    return r, out, pcb


def test_no_edge_cuts_exits_1_with_path_and_no_output(tmp_path):
    r, out, pcb = run_cli(tmp_path, "(kicad_pcb %s)" % FOOTPRINT_B)
    assert r.returncode == 1
    assert str(pcb) in r.stderr
    assert "Edge.Cuts" in r.stderr
    assert not out.exists()


def test_edge_cuts_on_other_layer_does_not_count(tmp_path):
    """非 Edge.Cuts 图层的图元不能当作板框。"""
    text = '(kicad_pcb (gr_rect (start 0 0) (end 50 50) (layer "F.SilkS")) %s)' % FOOTPRINT_B
    r, out, _ = run_cli(tmp_path, text)
    assert r.returncode == 1
    assert not out.exists()


def test_invalid_side_exits_2(tmp_path):
    r, out, _ = run_cli(tmp_path, "(kicad_pcb %s %s)" % (edge(50, 50), FOOTPRINT_B),
                        "--side", "X.Cu")
    assert r.returncode == 2
    assert not out.exists()


def test_empty_side_warns_and_outputs_zero_components(tmp_path):
    """所选板面（F.Cu）没有元件：输出空列表并给出警告，退出码 0。"""
    r, out, _ = run_cli(tmp_path, "(kicad_pcb %s %s)" % (edge(50, 50), FOOTPRINT_B),
                        "--side", "F.Cu")
    assert r.returncode == 0, r.stderr
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["components"] == []
    assert data["component_count"] == 0
    assert data["side"] == "F.Cu"
    assert "警告：未找到所选板面的元件" in r.stdout


def test_board_too_small_warns(tmp_path):
    r, out, _ = run_cli(tmp_path, "(kicad_pcb %s %s)" % (edge(0.5, 0.5), FOOTPRINT_B))
    assert r.returncode == 0, r.stderr
    assert "警告：板框尺寸异常" in r.stdout
    assert json.loads(out.read_text(encoding="utf-8"))["board"]["width_mm"] == 0.5


def test_board_too_large_warns(tmp_path):
    r, out, _ = run_cli(tmp_path, "(kicad_pcb %s %s)" % (edge(600, 600), FOOTPRINT_B))
    assert r.returncode == 0, r.stderr
    assert "警告：板框尺寸异常" in r.stdout
    assert json.loads(out.read_text(encoding="utf-8"))["board"]["width_mm"] == 600.0


def test_normal_board_has_no_frame_warning(tmp_path):
    r, _, _ = run_cli(tmp_path, "(kicad_pcb %s %s)" % (edge(50, 50), FOOTPRINT_B))
    assert r.returncode == 0, r.stderr
    assert "板框尺寸异常" not in r.stdout
