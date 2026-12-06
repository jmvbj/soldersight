// Feature: soldersight-ar-assistant, Property 13: 老手模式点选设为目标
// **Validates: Requirements 5.5**

import * as fc from 'fast-check';
import { Board, Component, Mode, StepState } from '../../Assets/SolderSight/logic/types';
import { completePad, createState, padKey, selectTarget, setMode } from '../../Assets/SolderSight/logic/stepController';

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

/** 随机状态与随机目标焊盘：随机完成一部分焊盘、随机模式，目标取自 order */
const caseArb: fc.Arbitrary<{ s: StepState; targetIdx: number }> = boardArb.chain((board) => {
  const base = createState(board);
  const last = Math.max(base.order.length - 1, 0);
  return fc
    .record({
      picks: fc.array(fc.nat({ max: last }), { maxLength: 20 }),
      mode: modeArb,
      targetIdx: fc.nat({ max: last }),
    })
    .map(({ picks, mode, targetIdx }) => {
      let s = setMode(base, mode);
      for (const i of picks) s = completePad(s, base.order[i]);
      return { s, targetIdx };
    });
});

const sortedDone = (s: StepState): string[] => [...s.done].sort();

describe('Property 13: 老手模式点选设为目标', () => {
  it('老手模式下 selectTarget 后 current 等于所选焊盘，且 done 不变', () => {
    fc.assert(
      fc.property(caseArb, ({ s, targetIdx }) => {
        const expert = setMode(s, 'expert');
        const target = expert.order[targetIdx];
        const doneBefore = sortedDone(expert);
        const next = selectTarget(expert, target);
        expect(next.current).not.toBeNull();
        expect(padKey(next.current!)).toBe(padKey(target));
        expect(next.mode).toBe('expert');
        expect(sortedDone(next)).toEqual(doneBefore);
        // 不得修改原状态的 done
        expect(sortedDone(expert)).toEqual(doneBefore);
      }),
      { numRuns: 200 },
    );
  });

  it('新手模式下 selectTarget 不改变 current', () => {
    fc.assert(
      fc.property(caseArb, ({ s, targetIdx }) => {
        const beginner = setMode(s, 'beginner');
        const target = beginner.order[targetIdx];
        const next = selectTarget(beginner, target);
        expect(next.current).toEqual(beginner.current);
        expect(next.mode).toBe('beginner');
        expect(sortedDone(next)).toEqual(sortedDone(beginner));
      }),
      { numRuns: 200 },
    );
  });
});
