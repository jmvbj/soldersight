// Feature: soldersight-ar-assistant, Property 9: 焊接顺序遵循分组
// **Validates: Requirements 5.8**
import * as fc from 'fast-check';
import { createState, padKey } from '../../Assets/SolderSight/logic/stepController';
import { Board, Component, COMPONENT_TYPES, Pad } from '../../Assets/SolderSight/logic/types';

/** 生成焊盘列表（编号在元件内唯一） */
const padsArb: fc.Arbitrary<Pad[]> = fc
  .array(fc.record({ u: fc.double({ min: 0, max: 1, noNaN: true }), v: fc.double({ min: 0, max: 1, noNaN: true }) }), {
    minLength: 1,
    maxLength: 4,
  })
  .map((arr) => arr.map((p, i) => ({ id: String(i + 1), u: p.u, v: p.v, w_mm: 0.9, h_mm: 0.6 })));

/** 生成元件：位号前缀随机、编号由下标保证唯一，group 为随机正整数 */
const componentArb = (idx: number): fc.Arbitrary<Component> =>
  fc
    .record({
      prefix: fc.constantFrom('R', 'C', 'U', 'D', 'Q', 'J', 'TP'),
      group: fc.integer({ min: 1, max: 6 }),
      type: fc.constantFrom(...COMPONENT_TYPES),
      pads: padsArb,
    })
    .map((r) => ({
      ref: `${r.prefix}${idx + 1}`,
      value: 'v',
      footprint: 'fp',
      type: r.type,
      group: r.group,
      center: { u: 0.5, v: 0.5 },
      rotation: 0,
      pads: r.pads,
    }));

/** 生成 Board_Data，元件数量含 0 个的边界情形 */
const boardArb: fc.Arbitrary<Board> = fc
  .integer({ min: 0, max: 24 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => componentArb(i))))
  .map((components) => ({
    board: { width_mm: 100, height_mm: 80, x_min: 0, x_max: 100, y_min: 0, y_max: 80 },
    side: 'B.Cu' as const,
    components,
  }));

describe('Property 9: 焊接顺序遵循分组', () => {
  it('order 中焊盘所属元件的 group 序列单调不减', () => {
    fc.assert(
      fc.property(boardArb, (board) => {
        const state = createState(board);
        const groupByRef = new Map(board.components.map((c) => [c.ref, c.group]));
        const groups = state.order.map((p) => groupByRef.get(p.ref) as number);
        for (let i = 1; i < groups.length; i++) {
          expect(groups[i]).toBeGreaterThanOrEqual(groups[i - 1]);
        }
        // groupOf 与元件 group 一致
        for (const p of state.order) {
          expect(state.groupOf[padKey(p)]).toBe(groupByRef.get(p.ref));
        }
      }),
      { numRuns: 200 },
    );
  });

  it('order 包含全部焊盘且无重复', () => {
    fc.assert(
      fc.property(boardArb, (board) => {
        const state = createState(board);
        const total = board.components.reduce((n, c) => n + c.pads.length, 0);
        expect(state.order.length).toBe(total);
        expect(new Set(state.order.map(padKey)).size).toBe(total);
      }),
      { numRuns: 100 },
    );
  });
});
