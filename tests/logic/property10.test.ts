// Feature: soldersight-ar-assistant, Property 10: 进度等于完成比例
// **Validates: Requirements 5.3**
import * as fc from 'fast-check';
import { completePad, createState, padKey, progress, selectTarget, setMode } from '../../Assets/SolderSight/logic/stepController';
import { Board, Component, PadRef, StepState } from '../../Assets/SolderSight/logic/types';

/** 生成 ref 唯一、焊盘 id 在元件内唯一的板数据（允许元件无焊盘、整板为空） */
const boardArb: fc.Arbitrary<Board> = fc
  .array(
    fc.record({
      group: fc.integer({ min: 1, max: 5 }),
      padCount: fc.integer({ min: 0, max: 4 }),
    }),
    { minLength: 0, maxLength: 12 },
  )
  .map((specs) => {
    const components: Component[] = specs.map((s, i) => ({
      ref: `R${i + 1}`,
      value: '10k',
      footprint: 'R_0603',
      type: 'res_0603',
      group: s.group,
      center: { u: 0.5, v: 0.5 },
      rotation: 0,
      pads: Array.from({ length: s.padCount }, (_, j) => ({
        id: String(j + 1),
        u: 0.5,
        v: 0.5,
        w_mm: 0.9,
        h_mm: 0.6,
      })),
    }));
    return {
      board: { width_mm: 50, height_mm: 50, x_min: 0, x_max: 50, y_min: 0, y_max: 50 },
      side: 'B.Cu' as const,
      components,
    };
  });

/** 操作序列：用下标选取焊盘（取模映射到 order），另含不存在的焊盘与重复完成 */
type Op =
  | { kind: 'complete'; idx: number }
  | { kind: 'select'; idx: number }
  | { kind: 'mode'; expert: boolean }
  | { kind: 'invalid' };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('complete' as const), idx: fc.nat(1000) }),
  fc.record({ kind: fc.constant('select' as const), idx: fc.nat(1000) }),
  fc.record({ kind: fc.constant('mode' as const), expert: fc.boolean() }),
  fc.constant({ kind: 'invalid' as const }),
);

function applyOp(s: StepState, op: Op): StepState {
  const pick = (idx: number): PadRef | null => (s.order.length === 0 ? null : s.order[idx % s.order.length]);
  switch (op.kind) {
    case 'complete': {
      const p = pick(op.idx);
      return p ? completePad(s, p) : s;
    }
    case 'select': {
      const p = pick(op.idx);
      return p ? selectTarget(s, p) : s;
    }
    case 'mode':
      return setMode(s, op.expert ? 'expert' : 'beginner');
    case 'invalid':
      return completePad(s, { ref: 'NOT_EXIST', padId: '0' });
  }
}

describe('Property 10: 进度等于完成比例', () => {
  it('任意操作序列后 progress = 已完成焊盘数 / 总焊盘数，且在 [0,1]', () => {
    fc.assert(
      fc.property(boardArb, fc.array(opArb, { maxLength: 40 }), (board, ops) => {
        let s = createState(board);
        for (const op of ops) {
          s = applyOp(s, op);
          const total = s.order.length;
          const doneCount = s.order.filter((p) => s.done.has(padKey(p))).length;
          const expected = total === 0 ? 0 : doneCount / total;
          const r = progress(s);
          expect(r).toBeCloseTo(expected, 12);
          expect(r).toBeGreaterThanOrEqual(0);
          expect(r).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('order 全部完成时 progress 等于 1（总焊盘数 > 0）', () => {
    fc.assert(
      fc.property(boardArb, fc.boolean(), (board, expert) => {
        let s = setMode(createState(board), expert ? 'expert' : 'beginner');
        fc.pre(s.order.length > 0);
        for (const p of [...s.order]) s = completePad(s, p);
        expect(progress(s)).toBe(1);
      }),
      { numRuns: 100 },
    );
  });

  it('初始状态 progress 为 0', () => {
    fc.assert(
      fc.property(boardArb, (board) => {
        expect(progress(createState(board))).toBe(0);
      }),
      { numRuns: 100 },
    );
  });
});
