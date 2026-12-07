// Feature: soldersight-v2-production, 任务 28.1：烙铁吸附判定（进入/退出迟滞不抖动）
// **Validates: Requirements 6.1, 6.2, 11.1**
import * as fc from 'fast-check';
import { decideSnap, DEFAULT_SNAP_PARAMS, SnapCandidate, SnapResult, sanitizeSnapParams } from '../Assets/SolderSight/logic/ironSnap';

const pad: SnapCandidate = { key: 'R1:1', xMm: 10, yMm: 10 };
const pad2: SnapCandidate = { key: 'R1:2', xMm: 14, yMm: 10 };

describe('decideSnap 单元测试', () => {
  it('水平 3 mm、高度 30 mm：进入吸附', () => {
    const r = decideSnap(13, 10, 30, [pad], null);
    expect(r.snapped).toBe(true);
    expect(r.target).toBe(pad);
  });

  it('进入边界：水平 4 mm / 高度 40 mm 吸附，超出任一项不吸附', () => {
    expect(decideSnap(14, 10, 40, [pad], null).snapped).toBe(true);
    expect(decideSnap(14.01, 10, 40, [pad], null).snapped).toBe(false);
    expect(decideSnap(10, 10, 40.01, [pad], null).snapped).toBe(false);
  });

  it('迟滞：已吸附时水平 5 mm / 高度 50 mm 仍保持，未吸附时同样位置不进入', () => {
    expect(decideSnap(15, 10, 50, [pad], pad.key).snapped).toBe(true);
    expect(decideSnap(15, 10, 50, [pad], null).snapped).toBe(false);
  });

  it('退出：水平 > 6 mm 或高度 > 60 mm', () => {
    expect(decideSnap(16.01, 10, 0, [pad], pad.key).snapped).toBe(false);
    expect(decideSnap(10, 10, 60.01, [pad], pad.key).snapped).toBe(false);
    expect(decideSnap(16, 10, 60, [pad], pad.key).snapped).toBe(true);
  });

  it('已吸附时保持当前焊盘，即使另一个更近；未吸附时取最近者', () => {
    expect(decideSnap(12.9, 10, 10, [pad, pad2], pad.key).target).toBe(pad);
    expect(decideSnap(12.9, 10, 10, [pad, pad2], null).target).toBe(pad2);
  });

  it('当前吸附的焊盘不在候选中（已完成）：按进入条件重新判定', () => {
    expect(decideSnap(9, 10, 10, [pad2], pad.key).snapped).toBe(false);
    expect(decideSnap(13, 10, 10, [pad2], pad.key).target).toBe(pad2);
  });

  it('候选为空、坐标非有限：不吸附', () => {
    expect(decideSnap(10, 10, 10, [], null).snapped).toBe(false);
    expect(decideSnap(NaN, 10, 10, [pad], null).snapped).toBe(false);
    expect(decideSnap(10, 10, Infinity, [pad], null).snapped).toBe(false);
  });

  it('参数兜底：退出范围不小于进入范围，非法值用默认值', () => {
    const p = sanitizeSnapParams({ enterHorizMm: 5, enterHeightMm: NaN, exitHorizMm: 2, exitHeightMm: -1 });
    expect(p.exitHorizMm).toBe(5);
    expect(p.enterHeightMm).toBe(DEFAULT_SNAP_PARAMS.enterHeightMm);
    expect(p.exitHeightMm).toBeGreaterThanOrEqual(p.enterHeightMm);
  });
});

describe('decideSnap 属性测试：迟滞不抖动', () => {
  it('单焊盘任意轨迹：状态只在越过对应阈值时变化，相同输入重复判定结果不变', () => {
    const P = DEFAULT_SNAP_PARAMS;
    const stepArb = fc.record({
      x: fc.double({ min: -5, max: 25, noNaN: true }),
      y: fc.double({ min: -5, max: 25, noNaN: true }),
      h: fc.double({ min: -5, max: 100, noNaN: true }),
    });
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 60 }), (steps) => {
        let key: string | null = null as string | null;
        for (const s of steps) {
          const horiz = Math.sqrt((s.x - pad.xMm) ** 2 + (s.y - pad.yMm) ** 2);
          const r: SnapResult = decideSnap(s.x, s.y, s.h, [pad], key);
          const expected: boolean =
            key !== null
              ? horiz <= P.exitHorizMm && s.h <= P.exitHeightMm
              : horiz <= P.enterHorizMm && s.h <= P.enterHeightMm;
          if (r.snapped !== expected) return false;
          // 相同输入再判定一次：结果必须相同（不振荡）
          const again = decideSnap(s.x, s.y, s.h, [pad], r.snapped ? pad.key : null);
          if (again.snapped !== r.snapped) return false;
          key = r.snapped ? pad.key : null;
        }
        return true;
      }),
      { numRuns: 200 },
    );
  });
});
