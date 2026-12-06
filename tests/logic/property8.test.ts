// Feature: soldersight-ar-assistant, Property 8: 完成推进到下一目标
// **Validates: Requirements 5.7, 6.5, 6.6**
import * as fc from 'fast-check';
import { completePad, createState, isAllDone, padKey } from '../../Assets/SolderSight/logic/stepController';
import { Board, Component, ComponentType, COMPONENT_TYPES, Mode, StepState } from '../../Assets/SolderSight/logic/types';

/** 生成随机元件：位号唯一（由下标保证）、至少 1 个焊盘、焊盘编号在元件内唯一 */
const componentArb = (idx: number): fc.Arbitrary<Component> =>
  fc
    .record({
      prefix: fc.constantFrom('R', 'C', 'U', 'D', 'Q', 'J', 'TP'),
      group: fc.integer({ min: 1, max: 5 }),
      type: fc.constantFrom<ComponentType>(...COMPONENT_TYPES),
      padCount: fc.integer({ min: 1, max: 6 }),
    })
    .map(({ prefix, group, type, padCount }) => ({
      ref: `${prefix}${idx + 1}`,
      value: '10k',
      footprint: 'R_0603',
      type,
      group,
      center: { u: 0.5, v: 0.5 },
      rotation: 0,
      pads: Array.from({ length: padCount }, (_, i) => ({
        id: String(i + 1),
        u: 0.5,
        v: 0.5,
        w_mm: 0.9,
        h_mm: 0.6,
      })),
    }));

/** 生成至少含 1 个焊盘的板数据 */
const boardArb: fc.Arbitrary<Board> = fc
  .integer({ min: 1, max: 12 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => componentArb(i))))
  .map((components) => ({
    board: { width_mm: 50, height_mm: 50, x_min: 0, x_max: 50, y_min: 0, y_max: 50 },
    side: 'B.Cu' as const,
    components,
  }));

/** 生成「任意状态 + 任意待完成焊盘」：随机模式、随机已完成子集、随机 current */
const scenarioArb = boardArb.chain((board) => {
  const base = createState(board);
  const n = base.order.length;
  return fc
    .record({
      mode: fc.constantFrom<Mode>('beginner', 'expert'),
      doneFlags: fc.array(fc.boolean(), { minLength: n, maxLength: n }),
      currentIdx: fc.integer({ min: 0, max: n - 1 }),
      targetIdx: fc.integer({ min: 0, max: n - 1 }),
    })
    .map(({ mode, doneFlags, currentIdx, targetIdx }) => {
      const done = new Set<string>();
      base.order.forEach((p, i) => {
        if (doneFlags[i]) done.add(padKey(p));
      });
      const state: StepState = { ...base, mode, done, current: base.order[currentIdx] };
      return { state, target: base.order[targetIdx] };
    });
});

describe('Property 8: 完成推进到下一目标', () => {
  it('完成后该焊盘属于 done；仍有未完成则 current 为 order 中第一个未完成，否则 current 为空且 isAllDone 为真', () => {
    fc.assert(
      fc.property(scenarioArb, ({ state, target }) => {
        const next = completePad(state, target);

        // 该焊盘已进入 done
        expect(next.done.has(padKey(target))).toBe(true);

        const firstPending = next.order.find((p) => !next.done.has(padKey(p))) ?? null;
        if (firstPending !== null) {
          expect(next.current).toEqual(firstPending);
          expect(isAllDone(next)).toBe(false);
        } else {
          expect(next.current).toBeNull();
          expect(isAllDone(next)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('不修改传入的原状态（不可变更新）', () => {
    fc.assert(
      fc.property(scenarioArb, ({ state, target }) => {
        const doneBefore = new Set(state.done);
        const currentBefore = state.current;
        completePad(state, target);
        expect(state.done).toEqual(doneBefore);
        expect(state.current).toBe(currentBefore);
      }),
      { numRuns: 100 },
    );
  });
});
