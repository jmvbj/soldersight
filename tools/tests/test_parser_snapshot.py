# -*- coding: utf-8 -*-
"""Parser 单元测试（快照）：对真实 esp.kicad_pcb 做固定值校验。

Validates: Requirements 2.2, 2.4, 2.8, 2.10, 11.8
"""

import json
import os
import shutil
import subprocess
import sys

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TOOLS = os.path.join(ROOT, "tools")
sys.path.insert(0, TOOLS)

import parse_pcb  # noqa: E402

PCB_PATH = os.environ.get(
    "SOLDERSIGHT_PCB",
    os.path.join(os.path.dirname(ROOT), "esp.kicad_pcb"),
)
PARSER = os.path.join(TOOLS, "parse_pcb.py")

# 真实文件背面各类型数量（电阻为 11，而非需求文字中的 12）
EXPECTED_COUNTS = {
    "res_0603": 11,
    "cap": 6,
    "diode_esd": 1,
    "ic": 1,
    "transistor": 1,
    "connector": 1,
    "testpoint": 3,
}

# 子进程强制 UTF-8 输出，避免 Windows 默认 GBK 导致解码失败
UTF8_ENV = {**os.environ, "PYTHONIOENCODING": "utf-8"}

needs_pcb = pytest.mark.skipif(
    not os.path.isfile(PCB_PATH), reason="本地不存在真实 esp.kicad_pcb（该文件不入库）"
)


@pytest.fixture(scope="module")
def board():
    with open(PCB_PATH, "r", encoding="utf-8") as f:
        return parse_pcb.parse_board(f.read())


@needs_pcb
def test_back_side_has_24_components(board):
    assert len(board["components"]) == 24
    assert board["side"] == "B.Cu"


@needs_pcb
def test_type_counts_match_real_pcb(board):
    assert parse_pcb.count_types(board["components"]) == EXPECTED_COUNTS


@needs_pcb
def test_no_unknown_type_and_no_warnings(board):
    assert all(c["type"] for c in board["components"])
    assert parse_pcb.collect_warnings(board) == []


@needs_pcb
def test_board_outline_is_50x50(board):
    b = board["board"]
    assert (b["x_min"], b["x_max"]) == (192.7, 242.7)
    assert (b["y_min"], b["y_max"]) == (77.8, 127.8)
    assert b["width_mm"] == 50.0 and b["height_mm"] == 50.0
    assert b["x_max"] - b["x_min"] == pytest.approx(50.0)
    assert b["y_max"] - b["y_min"] == pytest.approx(50.0)


@needs_pcb
def test_cli_outputs_json_and_exit_zero(tmp_path):
    out = tmp_path / "board.json"
    r = subprocess.run(
        [sys.executable, PARSER, PCB_PATH, "-o", str(out)],
        capture_output=True, text=True, encoding="utf-8", env=UTF8_ENV,
    )
    assert r.returncode == 0, r.stderr
    data = json.loads(out.read_text(encoding="utf-8"))
    assert len(data["components"]) == 24
    assert "警告" not in r.stdout


def test_missing_file_exit_nonzero_and_stderr_has_path(tmp_path):
    missing = tmp_path / "不存在的文件.kicad_pcb"
    r = subprocess.run(
        [sys.executable, PARSER, str(missing), "-o", str(tmp_path / "o.json")],
        capture_output=True, text=True, encoding="utf-8", env=UTF8_ENV,
    )
    assert r.returncode != 0
    assert str(missing) in r.stderr
    assert not (tmp_path / "o.json").exists()


def test_gitignore_lists_source_pcb():
    with open(os.path.join(ROOT, ".gitignore"), "r", encoding="utf-8") as f:
        lines = [ln.strip() for ln in f if ln.strip() and not ln.lstrip().startswith("#")]
    assert "esp.kicad_pcb" in lines


def test_source_pcb_not_tracked_by_git():
    """仓库内不存在该文件：基于 git 跟踪列表判断，本地忽略文件不算入库。"""
    if shutil.which("git") is None:
        pytest.skip("未安装 git")
    inside = subprocess.run(
        ["git", "rev-parse", "--is-inside-work-tree"],
        cwd=ROOT, capture_output=True, text=True,
    )
    if inside.returncode != 0:
        pytest.skip("当前目录不是 git 仓库，仅依赖 .gitignore 规则检查")
    r = subprocess.run(
        ["git", "ls-files", "--", "*.kicad_pcb"],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
    )
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip() == ""

