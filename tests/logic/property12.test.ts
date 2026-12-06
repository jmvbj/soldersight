// Feature: soldersight-ar-assistant, Property 12: 模式决定可见焊盘
// **Validates: Requirements 5.2, 5.4**

import * as fc from 'fast-check';
import { Board, Component, Mode, StepState } from '../../Assets/SolderSight/logic/types';
import {
  completePad,
  createState,
  padKey,
  selectTarget,
  setMode,
  visiblePads,
} from '../../Assets/SolderSight/logic/stepController';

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

/** 随机状态：随机完成一部分焊盘、随机点选目标（仅老手有效）、随机模式 */
const stateArb: fc.Arbitrary<StepState> = boardArb.chain((board) => {
  const base = createState(board);
  const idx = fc.nat({ max: Math.max(base.order.length - 1, 0) });
  return fc
    .record({
      donePicks: fc.array(idx, { maxLength: 20 }),
      selectPick: idx,
      mode: modeArb,
    })
    .map(({ donePicks, selectPick, mode }) => {
      let s = base;
      for (const i of donePicks) s = completePad(s, base.order[i]);
      // 先切到老手点选目标，再切到目标模式，使 current 可不等于首个未完成焊盘
      s = selectTarget(setMode(s, 'expert'), base.order[selectPick]);
      return setMode(s, mode);
    });
});

const keysOf = (pads: { ref: string; padId: string }[]): string[] => pads.map(padKey);

describe('Property 12: 模式决定可见焊盘', () => {
  it('老手模式下 visiblePads 等于全部焊盘', () => {
    fc.assert(
      fc.property(stateArb, (s0) => {
        const s = setMode(s0, 'expert');
        expect(keysOf(visiblePads(s))).toEqual(keysOf(s.order));
      }),
      { numRuns: 200 },
    );
  });

  it('新手模式下 visiblePads 仅为当前分组的未完成焊盘与当前焊盘', () => {
    fc.assert(
      fc.property(stateArb, (s0) => {
        const s = setMode(s0, 'beginner');
        const visible = keysOf(visiblePads(s));

        if (s.current === null) {
          expect(visible).toEqual([]);
          return;
        }
        const curKey = padKey(s.current);
        const group = s.groupOf[curKey];
        const expected = s.order
          .filter((p) => {
            const k = padKey(p);
            return k === curKey || (s.groupOf[k] === group && !s.done.has(k));
          })
          .map(padKey);

        expect(visible).toEqual(expected);
        // 当前焊盘必须可见
        expect(visible).toContain(curKey);
        // 可见焊盘要么是当前焊盘，要么属于当前分组且未完成
        for (const k of visible) {
          if (k === curKey) continue;
          expect(s.groupOf[k]).toBe(group);
          expect(s.done.has(k)).toBe(false);
        }
        // 其余焊盘（其它分组或已完成）不可见
        for (const p of s.order) {
          const k = padKey(p);
          const shouldShow = k === curKey || (s.groupOf[k] === group && !s.done.has(k));
          if (!shouldShow) expect(visible).not.toContain(k);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('新手模式可见焊盘是老手模式可见焊盘的子集', () => {
    fc.assert(
      fc.property(stateArb, (s0) => {
        const all = new Set(keysOf(visiblePads(setMode(s0, 'expert'))));
        for (const k of keysOf(visiblePads(setMode(s0, 'beginner')))) {
          expect(all.has(k)).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });
});
