#!/usr/bin/env python3
"""生成跨语言 Board_Id 测试向量：demo/tests/fixtures/board_id_vectors.json。

期望值全部由 parse_pcb.compute_board_id（Python 基准实现）计算。
用法（在 demo 目录下）：python tools/gen_board_id_vectors.py
"""
import json
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from parse_pcb import board_id_canonical, compute_board_id  # noqa: E402

OUT = os.path.join(HERE, "..", "tests", "fixtures", "board_id_vectors.json")


def comp(ref, pads):
    return {
        "ref": ref,
        "value": "x",
        "footprint": "fp",
        "type": "unknown",
        "group": 1,
        "center": {"u": 0.5, "v": 0.5},
        "rotation": 0,
        "pads": [{"id": i, "u": u, "v": v} for i, u, v in pads],
    }


def board(side, w, h, comps):
    return {
        "schema_version": 2,
        "side": side,
        "board": {"width_mm": w, "height_mm": h},
        "components": comps,
    }


def fixed_cases():
    cases = []
    # 焊盘 id 1/2/10：整串排序下 "10@..." 排在 "1@..." 之前
    cases.append(("pad ids 1,2,10", board("B.Cu", 50.0, 30.0, [
        comp("R1", [("1", 0.1, 0.2), ("2", 0.3, 0.4), ("10", 0.5, 0.6)]),
    ])))
    cases.append(("pad ids reversed input order", board("F.Cu", 50.0, 30.0, [
        comp("U1", [("10", 0.5, 0.6), ("2", 0.3, 0.4), ("1", 0.1, 0.2)]),
    ])))
    # 同 id 不同坐标：按整串比较
    cases.append(("duplicate pad id", board("B.Cu", 40.0, 30.0, [
        comp("TP1", [("1", 0.9, 0.1), ("1", 0.1, 0.9)]),
    ])))
    # 负数平局（精确可表示的二进制小数）：Python 靠近 0，JS toFixed 远离 0
    cases.append(("negative tie 3 digits", board("B.Cu", 50.0, 30.0, [
        comp("C1", [("1", -0.0625, -0.1875), ("2", 0.0625, 0.1875)]),
    ])))
    cases.append(("negative tie 3 digits large", board("B.Cu", 50.0, 30.0, [
        comp("C2", [("1", -1.0625, -2.3125), ("2", -0.0005, 0.0005)]),
    ])))
    # 宽高平局（2 位）
    cases.append(("size tie 2 digits", board("B.Cu", 50.125, 30.375, [
        comp("R1", [("1", 0.0, 0.0)]),
    ])))
    cases.append(("negative size tie", board("B.Cu", -50.125, -30.375, [
        comp("R1", [("1", 0.0, 0.0)]),
    ])))
    # 负零
    cases.append(("negative zero", board("B.Cu", 50.0, 30.0, [
        comp("R1", [("1", -0.0, 0.0), ("2", -0.0004, 0.0004)]),
    ])))
    # 位号自然序
    cases.append(("ref natural order", board("B.Cu", 50.0, 30.0, [
        comp("R10", [("1", 0.1, 0.1)]),
        comp("R2", [("1", 0.2, 0.2)]),
        comp("C1", [("1", 0.3, 0.3)]),
        comp("R1", [("1", 0.4, 0.4)]),
        comp("TP3", [("1", 0.5, 0.5)]),
    ])))
    # 数字相同时按完整位号
    cases.append(("ref same number", board("B.Cu", 50.0, 30.0, [
        comp("R01", [("1", 0.1, 0.1)]),
        comp("R1", [("1", 0.2, 0.2)]),
    ])))
    # 非 ASCII 与超出 BMP 的字符：码点序与 UTF-16 码元序不同
    cases.append(("non-ascii pad ids", board("B.Cu", 50.0, 30.0, [
        comp("J1", [("\U0001F600", 0.1, 0.1), ("\uFF21", 0.2, 0.2), ("A", 0.3, 0.3)]),
    ])))
    cases.append(("empty components", board("F.Cu", 10.0, 10.0, [])))
    cases.append(("component without pads", board("B.Cu", 10.0, 10.0, [comp("R1", [])])))
    return cases


def random_cases(n=20, seed=20240601):
    rng = random.Random(seed)
    cases = []
    for k in range(n):
        comps = []
        for ci in range(rng.randint(1, 8)):
            ref = rng.choice(["R", "C", "U", "Q", "D", "TP", "J"]) + str(rng.randint(1, 120))
            pads = []
            for _ in range(rng.randint(0, 12)):
                pid = str(rng.choice([rng.randint(1, 30), rng.randint(1, 120)]))
                # 混合普通小数与 1/16 倍数（易出现平局）
                if rng.random() < 0.4:
                    u = rng.randint(-160, 160) / 16.0
                    v = rng.randint(-160, 160) / 16.0
                else:
                    u = round(rng.uniform(-1, 2), 4)
                    v = round(rng.uniform(-1, 2), 4)
                pads.append((pid, u, v))
            comps.append(comp(ref, pads))
        side = rng.choice(["F.Cu", "B.Cu"])
        w = round(rng.uniform(5, 200), 4)
        h = round(rng.uniform(5, 200), 4)
        cases.append(("random %d" % k, board(side, w, h, comps)))
    return cases


def main():
    vectors = []
    for name, data in fixed_cases() + random_cases():
        vectors.append({
            "name": name,
            "input": data,
            "canonical": board_id_canonical(data),
            "expected": compute_board_id(data),
        })
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(vectors, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("写出 %d 组向量 -> %s" % (len(vectors), os.path.abspath(OUT)))


if __name__ == "__main__":
    main()
