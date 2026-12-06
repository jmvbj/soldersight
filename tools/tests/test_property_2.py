# -*- coding: utf-8 -*-
"""属性测试：Property 2 —— 输出元件字段完整且无网络名。

**Property 2: 输出元件字段完整且无网络名**
**Validates: Requirements 2.3, 2.6**
"""

import json
import os
import sys
from typing import Any, List

from hypothesis import given, settings, strategies as st

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import parse_pcb  # noqa: E402

# 输出元件必须具备的字段（需求 2.3）
REQUIRED_FIELDS = ("ref", "value", "footprint", "center", "rotation", "pads", "type", "group")
# 焊盘必须具备的字段
REQUIRED_PAD_FIELDS = ("id", "u", "v", "w_mm", "h_mm")
# 任何层级都不允许出现的网络相关键名
FORBIDDEN_KEYS = {"net", "nets", "net_name", "netname", "net_id", "netid", "netclass"}

# 位号前缀 -> 封装名（封装名刻意避开会干扰类型归类的关键词）
PREFIX_TO_FOOTPRINT = {
    "R": "Lib:FP_RES",
    "C": "Lib:FP_CAP",
    "D": "Lib:FP_DIO",
    "U": "Lib:FP_IC",
    "Q": "Lib:FP_TRN",
    "J": "Lib:FP_CON",
    "TP": "Lib:FP_TPT",
}

# 数值只用数字与单位字符，避免触发类型归类的关键词
value_st = st.text(alphabet="0123456789.kunp", min_size=1, max_size=6)
# 网络名带唯一标记，便于检查它是否泄漏进输出
net_name_st = st.integers(min_value=0, max_value=10**6).map(lambda n: "NETMARK_%d" % n)
coord_st = st.floats(min_value=-5, max_value=5, allow_nan=False, allow_infinity=False)
rot_st = st.sampled_from([0, 90, 180, 270, -90])


@st.composite
def pad_text(draw, idx: int) -> str:
    net_id = draw(st.integers(min_value=1, max_value=99))
    net_name = draw(net_name_st)
    return '(pad "%d" smd rect (at %.3f %.3f) (size %.2f %.2f) (layers "B.Cu") (net %d "%s"))' % (
        idx,
        draw(coord_st),
        draw(coord_st),
        draw(st.floats(min_value=0.2, max_value=3, allow_nan=False, allow_infinity=False)),
        draw(st.floats(min_value=0.2, max_value=3, allow_nan=False, allow_infinity=False)),
        net_id,
        net_name,
    )


@st.composite
def footprint_text(draw, layer: str, serial: int) -> str:
    prefix = draw(st.sampled_from(sorted(PREFIX_TO_FOOTPRINT)))
    ref = "%s%d" % (prefix, serial)
    pad_count = draw(st.integers(min_value=1, max_value=4))
    pads = [draw(pad_text(i + 1)) for i in range(pad_count)]
    return '(footprint "%s" (layer "%s") (at %.3f %.3f %d) (property "Reference" "%s") ' \
           '(property "Value" "%s") %s)' % (
               PREFIX_TO_FOOTPRINT[prefix],
               layer,
               draw(st.floats(min_value=192.7, max_value=242.7, allow_nan=False, allow_infinity=False)),
               draw(st.floats(min_value=77.8, max_value=127.8, allow_nan=False, allow_infinity=False)),
               draw(rot_st),
               ref,
               draw(value_st),
               " ".join(pads),
           )


@st.composite
def pcb_text(draw) -> str:
    """生成含 net 信息的合成 PCB 文本：至少一个背面元件，可混入正面元件与顶层 net 声明。"""
    layers = draw(st.lists(st.sampled_from(["B.Cu", "F.Cu"]), min_size=1, max_size=8))
    if "B.Cu" not in layers:
        layers.append("B.Cu")
    fps = [draw(footprint_text(layer, i + 1)) for i, layer in enumerate(layers)]
    nets = " ".join('(net %d "%s")' % (i, draw(net_name_st)) for i in range(1, 4))
    # 第二版 Parser 要求 Edge.Cuts 板框：矩形与元件坐标范围一致
    edge = '(gr_rect (start 192.7 77.8) (end 242.7 127.8) (layer "Edge.Cuts"))'
    return "(kicad_pcb (version 20240108) %s %s %s)" % (edge, nets, " ".join(fps))


def _walk(obj: Any, path: str = "$"):
    """递归遍历 JSON 对象，产出 (路径, 键或None, 值)。"""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield path, k, v
            yield from _walk(v, "%s.%s" % (path, k))
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from _walk(v, "%s[%d]" % (path, i))


@settings(max_examples=100, deadline=None)
@given(pcb_text())
def test_property_2_fields_complete_and_no_net_names(text: str) -> None:
    data = parse_pcb.parse_board(text)
    comps: List[dict] = data["components"]

    # 至少有一个背面元件，且全部被输出
    assert comps

    for comp in comps:
        # 字段完整
        for field in REQUIRED_FIELDS:
            assert field in comp, "元件 %s 缺少字段 %s" % (comp.get("ref"), field)
        assert comp["ref"] and comp["value"] and comp["footprint"]
        assert comp["type"] in parse_pcb.TYPE_TO_GROUP
        assert comp["group"] == parse_pcb.TYPE_TO_GROUP[comp["type"]]
        assert set(comp["center"]) == {"u", "v"}
        assert isinstance(comp["rotation"], float)
        assert comp["pads"], "焊盘列表不应为空"
        for pad in comp["pads"]:
            for field in REQUIRED_PAD_FIELDS:
                assert field in pad, "焊盘缺少字段 %s" % field

    # 任何层级都不出现网络名字段
    for path, key, _value in _walk(data):
        assert key.lower() not in FORBIDDEN_KEYS, "输出含网络字段：%s.%s" % (path, key)

    # 网络名字符串不得泄漏到输出 JSON 的任何位置
    dumped = json.dumps(data, ensure_ascii=False)
    assert "NETMARK_" not in dumped
