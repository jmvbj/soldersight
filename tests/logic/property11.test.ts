// Feature: soldersight-ar-assistant, Property 11: 模式切换保留完成状态
// **Validates: Requirements 5.6**

import * as fc from 'fast-check';
import { Board, Component, Mode, StepState } from '../../Assets/SolderSight/logic/types';
import { completePad, createState, padKey, setMode } from '../../Assets/SolderSight/logic/stepController';

/** 生成带若干焊盘的元件（位号唯一由外层保证） */
const componentArb = (idx: number): fc.Arbitrary<Component> =>
  fc
    .record({
      group: fc.integer({ min: 1, max: 4 }),
      padCount: fc.integer({ min: 1, max: 4 }),
    })
    .map(({ group, padCount }) => ({
      ref: `C${idx + 1}`,
      value: '1uF',
      footprint: 'C_0603',
      type: 'cap' as const,
      group,
      center: { u: 0.5, v: 0.5 },
      rotation: 0,
      pads: Array.from({ length: padCount }, (_, i) => ({
        id: String(i + 1),
        u: 0.5,
        v: 0.5,
        w_mm: 1,
        h_mm: 1,
      })),
    }));

const boardArb: fc.Arbitrary<Board> = fc
  .integer({ min: 1, max: 6 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => componentArb(i))))
  .map((components) => ({
    board: { width_mm: 50, height_mm: 50, x_min: 0, x_max: 50, y_min: 0, y_max: 50 },
    side: 'B.Cu' as const,
    components,
  }));

const modeArb: fc.Arbitrary<Mode> = fc.constantFrom<Mode>('beginner', 'expert');

/** 随机状态：对板子上的焊盘随机完成一部分，并随机起始模式 */
const stateArb: fc.Arbitrary<StepState> = boardArb.chain((board) => {
  const base = createState(board);
  return fc
    .record({
      picks: fc.array(fc.nat({ max: Math.max(base.order.length - 1, 0) }), { maxLength: 20 }),
      mode: modeArb,
    })
    .map(({ picks, mode }) => {
      let s = setMode(base, mode);
      for (const i of picks) s = completePad(s, base.order[i]);
      return s;
    });
});

const sortedDone = (s: StepState): string[] => [...s.done].sort();

describe('Property 11: 模式切换保留完成状态', () => {
  it('任意切换序列前后 done 集合完全相同', () => {
    fc.assert(
      fc.property(stateArb, fc.array(modeArb, { maxLength: 15 }), (s0, modes) => {
        const before = sortedDone(s0);
        let s = s0;
        for (const m of modes) {
          s = setMode(s, m);
          expect(sortedDone(s)).toEqual(before);
        }
        // 切换不得修改原状态的 done
        expect(sortedDone(s0)).toEqual(before);
        // done 中元素均为合法 key
        const keys = new Set(s0.order.map(padKey));
        for (const k of s.done) expect(keys.has(k)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('连续切换两次回到原模式，且 done 不变', () => {
    fc.assert(
      fc.property(stateArb, (s0) => {
        const other: Mode = s0.mode === 'beginner' ? 'expert' : 'beginner';
        const s2 = setMode(setMode(s0, other), s0.mode);
        expect(s2.mode).toBe(s0.mode);
        expect(sortedDone(s2)).toEqual(sortedDone(s0));
      }),
      { numRuns: 200 },
    );
  });
});
