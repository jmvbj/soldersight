# -*- coding: utf-8 -*-
"""属性测试：背面坐标换算落在板面内且为镜像。

Feature: soldersight-ar-assistant, Property 3: 背面坐标换算落在板面内且为镜像
**Validates: Requirements 2.5, 3.6**
"""

import os
import sys

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

# 将 tools 目录加入导入路径，以便导入 parse_pcb
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from parse_pcb import (  # noqa: E402
    BOARD_SIZE_MM,
    X_MAX,
    X_MIN,
    Y_MAX,
    Y_MIN,
    from_uv,
    to_uv,
)

# 浮点误差容差
EPS = 1e-9
# 单调性比较时两点之间的最小间距（毫米），远大于浮点误差
MIN_GAP = 1e-3

# 板框内的坐标（含边界）
x_in_board = st.floats(min_value=X_MIN, max_value=X_MAX,
                       allow_nan=False, allow_infinity=False)
y_in_board = st.floats(min_value=Y_MIN, max_value=Y_MAX,
                       allow_nan=False, allow_infinity=False)


@settings(max_examples=200)
@given(x=x_in_board, y=y_in_board)
def test_uv_inside_board(x, y):
    """板框内任意坐标换算后 0 <= u, v <= 1。"""
    u, v = to_uv(x, y)
    assert -EPS <= u <= 1 + EPS
    assert -EPS <= v <= 1 + EPS


@settings(max_examples=200)
@given(x1=x_in_board, x2=x_in_board, y=y_in_board)
def test_u_decreases_with_x(x1, x2, y):
    """x 增大时 u 减小（左右镜像）；y 固定时 v 不变。"""
    if abs(x1 - x2) < MIN_GAP:
        return
    lo, hi = (x1, x2) if x1 < x2 else (x2, x1)
    u_lo, v_lo = to_uv(lo, y)
    u_hi, v_hi = to_uv(hi, y)
    assert u_hi < u_lo
    assert v_hi == v_lo


@settings(max_examples=200)
@given(x=x_in_board, y1=y_in_board, y2=y_in_board)
def test_v_increases_with_y(x, y1, y2):
    """y 增大时 v 增大；x 固定时 u 不变。"""
    if abs(y1 - y2) < MIN_GAP:
        return
    lo, hi = (y1, y2) if y1 < y2 else (y2, y1)
    u_lo, v_lo = to_uv(x, lo)
    u_hi, v_hi = to_uv(x, hi)
    assert v_hi > v_lo
    assert u_hi == u_lo


@settings(max_examples=200)
@given(x=x_in_board, y=y_in_board)
def test_round_trip(x, y):
    """对 (u, v) 反向换算可还原 (x, y)。"""
    u, v = to_uv(x, y)
    x2, y2 = from_uv(u, v)
    assert x2 == pytest.approx(x, abs=1e-6)
    assert y2 == pytest.approx(y, abs=1e-6)


def test_board_corners():
    """四个板角的具体示例：背面视角下左右镜像。"""
    assert BOARD_SIZE_MM == pytest.approx(X_MAX - X_MIN)
    assert BOARD_SIZE_MM == pytest.approx(Y_MAX - Y_MIN)
    assert to_uv(X_MAX, Y_MIN) == pytest.approx((0.0, 0.0))
    assert to_uv(X_MIN, Y_MIN) == pytest.approx((1.0, 0.0))
    assert to_uv(X_MAX, Y_MAX) == pytest.approx((0.0, 1.0))
    assert to_uv(X_MIN, Y_MAX) == pytest.approx((1.0, 1.0))
