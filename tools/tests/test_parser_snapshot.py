# -*- coding: utf-8 -*-
"""Parser 单元测试（快照）：对真实 esp.kicad_pcb 做固定值校验。

Validates: Requirements 2.2, 2.4, 2.8, 2.10, 11.8
第二版补充：Requirements 1.5, 1.6, 2.6, 2.7, 3.3, 4.1, 24.1
"""

import json
import os
import re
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
# 第一版提交的 board.json 副本（不依赖会被重新生成的 Assets 下数据文件）
V1_BOARD_JSON = os.path.join(os.path.dirname(__file__), "fixtures", "board_v1.json")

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
    not os.path.isfile(PCB_PATH),
    reason="SOLDERSIGHT_PCB 未设置且本地不存在真实 esp.kicad_pcb（该文件不入库）",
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
def test_board_frame_matches_edge_cuts_bbox(board):
    """板框来自 Edge.Cuts 包围盒（替换第一版写死 50x50 常量的断言）。"""
    with open(PCB_PATH, "r", encoding="utf-8") as f:
        pcb = parse_pcb.tokenize_parse(f.read())[0]
    pts = parse_pcb.edge_cut_points(pcb)
    assert pts, "真实 PCB 应含 Edge.Cuts 图元"
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    b = board["board"]
    assert b["x_min"] == pytest.approx(min(xs), abs=1e-4)
    assert b["x_max"] == pytest.approx(max(xs), abs=1e-4)
    assert b["y_min"] == pytest.approx(min(ys), abs=1e-4)
    assert b["y_max"] == pytest.approx(max(ys), abs=1e-4)
    assert b["width_mm"] == pytest.approx(b["x_max"] - b["x_min"], abs=1e-4)
    assert b["height_mm"] == pytest.approx(b["y_max"] - b["y_min"], abs=1e-4)


@needs_pcb
def test_v2_metadata_fields(board):
    """第二版新增字段：schema_version、component_count、board_id。"""
    assert board["schema_version"] == 2
    assert board["component_count"] == len(board["components"]) == 24
    assert re.fullmatch(r"[0-9a-f]{8}", board["board_id"])
    assert board["board_id"] == parse_pcb.compute_board_id(board)
    # 对第一版真实 PCB（背面）的回归快照
    assert board["board_id"] == "252aca63"


@needs_pcb
def test_default_output_matches_v1_board_json(board):
    """默认参数输出的位号集合、类型、焊盘 u/v 与第一版 board.json 一致（容差 0.0001）。"""
    with open(V1_BOARD_JSON, "r", encoding="utf-8") as f:
        v1 = json.load(f)
    assert board["side"] == v1["side"]
    for k, v in v1["board"].items():
        assert board["board"][k] == pytest.approx(v, abs=1e-4), k
    new = {c["ref"]: c for c in board["components"]}
    old = {c["ref"]: c for c in v1["components"]}
    assert set(new) == set(old)
    for ref, oc in old.items():
        nc = new[ref]
        assert nc["type"] == oc["type"], ref
        assert nc["group"] == oc["group"], ref
        assert nc["rotation"] == pytest.approx(oc["rotation"], abs=1e-4), ref
        assert nc["center"]["u"] == pytest.approx(oc["center"]["u"], abs=1e-4), ref
        assert nc["center"]["v"] == pytest.approx(oc["center"]["v"], abs=1e-4), ref
        assert [p["id"] for p in nc["pads"]] == [p["id"] for p in oc["pads"]], ref
        for np_, op in zip(nc["pads"], oc["pads"]):
            assert np_["u"] == pytest.approx(op["u"], abs=1e-4), (ref, op["id"])
            assert np_["v"] == pytest.approx(op["v"], abs=1e-4), (ref, op["id"])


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
    assert data["schema_version"] == 2
    assert data["component_count"] == 24
    assert re.fullmatch(r"[0-9a-f]{8}", data["board_id"])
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
    # tools/fixtures/ 下的合成示例板允许入库
    tracked = [
        p for p in r.stdout.split() if not p.replace("\\", "/").startswith("tools/fixtures/")
    ]
    assert tracked == []
