# -*- coding: utf-8 -*-
"""属性测试：坐标换算落在板面内，B.Cu 左右镜像，F.Cu 不镜像，往返可还原。

Feature: soldersight-ar-assistant, Property 3: 背面坐标换算落在板面内且为镜像
（第二版：to_uv / from_uv 增加 frame 与 side 参数，板框不再写死）
**Validates: Requirements 2.5, 3.6**
"""

import os
import sys

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

# 将 tools 目录加入导入路径，以便导入 parse_pcb
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from parse_pcb import Frame, from_uv, to_uv  # noqa: E402

# 浮点误差容差
EPS = 1e-9
# 单调性比较时两点之间的最小间距（毫米），远大于浮点误差
MIN_GAP = 1e-3

# 第一版真实板框，用作固定示例
ESP_FRAME = Frame(192.7, 242.7, 77.8, 127.8)

SIDES = ["F.Cu", "B.Cu"]


@st.composite
def frame_and_point(draw):
    """随机板框（非正方形）与框内一点。"""
    x_min = draw(st.floats(min_value=-200, max_value=200, allow_nan=False, allow_infinity=False))
    y_min = draw(st.floats(min_value=-200, max_value=200, allow_nan=False, allow_infinity=False))
    w = draw(st.floats(min_value=1, max_value=300, allow_nan=False, allow_infinity=False))
    h = draw(st.floats(min_value=1, max_value=300, allow_nan=False, allow_infinity=False))
    frame = Frame(x_min, x_min + w, y_min, y_min + h)
    x = draw(st.floats(min_value=frame.x_min, max_value=frame.x_max,
                       allow_nan=False, allow_infinity=False))
    y = draw(st.floats(min_value=frame.y_min, max_value=frame.y_max,
                       allow_nan=False, allow_infinity=False))
    return frame, x, y


@settings(max_examples=200)
@given(fp=frame_and_point(), side=st.sampled_from(SIDES))
def test_uv_inside_board(fp, side):
    """板框内任意坐标换算后 0 <= u, v <= 1（两个板面）。"""
    frame, x, y = fp
    u, v = to_uv(x, y, frame, side)
    assert -EPS <= u <= 1 + EPS
    assert -EPS <= v <= 1 + EPS


@settings(max_examples=200)
@given(fp=frame_and_point(), x2=st.floats(min_value=0, max_value=1))
def test_u_direction_by_side(fp, x2):
    """x 增大时：B.Cu 的 u 减小（左右镜像），F.Cu 的 u 增大；y 固定时 v 不变。"""
    frame, x1, y = fp
    xb = frame.x_min + x2 * frame.width
    if abs(x1 - xb) < MIN_GAP:
        return
    lo, hi = (x1, xb) if x1 < xb else (xb, x1)
    u_lo, v_lo = to_uv(lo, y, frame, "B.Cu")
    u_hi, v_hi = to_uv(hi, y, frame, "B.Cu")
    assert u_hi < u_lo
    assert v_hi == v_lo
    f_lo, fv_lo = to_uv(lo, y, frame, "F.Cu")
    f_hi, fv_hi = to_uv(hi, y, frame, "F.Cu")
    assert f_hi > f_lo
    assert fv_hi == fv_lo


@settings(max_examples=200)
@given(fp=frame_and_point(), y2=st.floats(min_value=0, max_value=1),
       side=st.sampled_from(SIDES))
def test_v_increases_with_y(fp, y2, side):
    """y 增大时 v 增大；x 固定时 u 不变（两个板面）。"""
    frame, x, y1 = fp
    yb = frame.y_min + y2 * frame.height
    if abs(y1 - yb) < MIN_GAP:
        return
    lo, hi = (y1, yb) if y1 < yb else (yb, y1)
    u_lo, v_lo = to_uv(x, lo, frame, side)
    u_hi, v_hi = to_uv(x, hi, frame, side)
    assert v_hi > v_lo
    assert u_hi == u_lo


@settings(max_examples=200)
@given(fp=frame_and_point(), side=st.sampled_from(SIDES))
def test_round_trip(fp, side):
    """对 (u, v) 反向换算可还原 (x, y)。"""
    frame, x, y = fp
    u, v = to_uv(x, y, frame, side)
    x2, y2 = from_uv(u, v, frame, side)
    assert x2 == pytest.approx(x, abs=1e-6)
    assert y2 == pytest.approx(y, abs=1e-6)


def test_back_board_corners():
    """B.Cu 四个板角的具体示例：背面视角下左右镜像。"""
    f = ESP_FRAME
    assert f.width == pytest.approx(50.0) and f.height == pytest.approx(50.0)
    assert to_uv(f.x_max, f.y_min, f, "B.Cu") == pytest.approx((0.0, 0.0))
    assert to_uv(f.x_min, f.y_min, f, "B.Cu") == pytest.approx((1.0, 0.0))
    assert to_uv(f.x_max, f.y_max, f, "B.Cu") == pytest.approx((0.0, 1.0))
    assert to_uv(f.x_min, f.y_max, f, "B.Cu") == pytest.approx((1.0, 1.0))


def test_front_board_corners_not_mirrored():
    """F.Cu 四个板角：不镜像，u 随 x 增大。"""
    f = ESP_FRAME
    assert to_uv(f.x_min, f.y_min, f, "F.Cu") == pytest.approx((0.0, 0.0))
    assert to_uv(f.x_max, f.y_min, f, "F.Cu") == pytest.approx((1.0, 0.0))
    assert to_uv(f.x_min, f.y_max, f, "F.Cu") == pytest.approx((0.0, 1.0))
    assert to_uv(f.x_max, f.y_max, f, "F.Cu") == pytest.approx((1.0, 1.0))
