// Feature: soldersight-v2-production, Property 3: Board_Id 确定且与元件顺序无关
// **Validates: Requirements 3.1, 3.4**
// 以 Python（tools/parse_pcb.py）为基准：向量由 tools/gen_board_id_vectors.py 生成。
import * as fc from 'fast-check';
import * as fs from 'fs';
import * as path from 'path';
import { canonicalBoardString, computeBoardId } from '../../Assets/SolderSight/logic/boardId';
import { Board, Component, Pad } from '../../Assets/SolderSight/logic/types';
import { demoSmallBoard } from '../../Assets/SolderSight/data/sample_boards';

interface Vector {
  name: string;
  input: Board;
  canonical: string;
  expected: string;
}

const VECTORS: Vector[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'board_id_vectors.json'), 'utf-8'),
);

const NUM_RUNS = 100;

function mkPad(id: string, u: number, v: number): Pad {
  return { id, u, v, w_mm: 1, h_mm: 1 };
}

function mkBoard(comps: Component[], w = 50, h = 30): Board {
  return {
    board: { width_mm: w, height_mm: h, x_min: 0, x_max: w, y_min: 0, y_max: h },
    side: 'B.Cu',
    components: comps,
  };
}

function mkComp(ref: string, pads: Pad[]): Component {
  return {
    ref,
    value: 'x',
    footprint: 'fp',
    type: 'unknown' as Component['type'],
    group: 1,
    center: { u: 0.5, v: 0.5 },
    rotation: 0,
    pads,
  };
}

describe('Property 3: TypeScript Board_Id 与 Python 一致', () => {
  it('测试向量至少 10 组', () => {
    expect(VECTORS.length).toBeGreaterThanOrEqual(10);
  });

  it.each(VECTORS.map((v) => [v.name, v] as const))('向量 %s：规范串与 Board_Id 等于 Python', (_n, v) => {
    expect(canonicalBoardString(v.input)).toBe(v.canonical);
    expect(computeBoardId(v.input)).toBe(v.expected);
  });

  it('焊盘 id 为 1/2/10：整串码点序，10 排在 1 之前', () => {
    const b = mkBoard([mkComp('R1', [mkPad('1', 0.1, 0.2), mkPad('2', 0.3, 0.4), mkPad('10', 0.5, 0.6)])]);
    expect(canonicalBoardString(b)).toBe(
      'B.Cu|50.00|30.00|R1:10@0.500,0.600;1@0.100,0.200;2@0.300,0.400',
    );
  });

  it('负数平局靠近 0，正数平局远离 0', () => {
    const b = mkBoard([mkComp('C1', [mkPad('1', -0.0625, -0.1875), mkPad('2', 0.0625, 0.1875)])]);
    expect(canonicalBoardString(b)).toBe('B.Cu|50.00|30.00|C1:1@-0.062,-0.187;2@0.063,0.188');
  });

  it('真实板 board.json：TS 结果等于其中的 board_id（252aca63）', () => {
    const file = path.join(__dirname, '..', '..', 'Assets', 'SolderSight', 'data', 'board.json');
    const board = JSON.parse(fs.readFileSync(file, 'utf-8')) as Board;
    expect(board.board_id).toBe('252aca63');
    expect(computeBoardId(board)).toBe('252aca63');
  });

  it('示例板 demo-small：Board_Id 等于 288300cb', () => {
    expect(demoSmallBoard.board_id).toBe('288300cb');
    expect(computeBoardId(demoSmallBoard)).toBe('288300cb');
  });

  // 随机 Board_Data：8 位十六进制、确定、与元件及焊盘顺序无关
  const padArb = fc.record({
    id: fc.constantFrom('1', '2', '3', '10', '11', '20', 'A1', 'B2', 'MP'),
    u: fc.double({ min: -2, max: 3, noNaN: true }),
    v: fc.double({ min: -2, max: 3, noNaN: true }),
  });
  const refArb = fc.tuple(fc.constantFrom('R', 'C', 'U', 'TP', 'Q'), fc.integer({ min: 1, max: 150 }))
    .map(([p, n]) => `${p}${n}`);
  const boardArb = fc
    .record({
      refs: fc.uniqueArray(refArb, { minLength: 1, maxLength: 8 }),
      pads: fc.array(fc.array(padArb, { maxLength: 8 }), { minLength: 8, maxLength: 8 }),
      w: fc.double({ min: 1, max: 300, noNaN: true }),
      h: fc.double({ min: 1, max: 300, noNaN: true }),
    })
    .map(({ refs, pads, w, h }) =>
      mkBoard(refs.map((r, i) => mkComp(r, pads[i].map((p) => mkPad(p.id, p.u, p.v)))), w, h),
    );

  it('随机板：8 位小写十六进制且确定', () => {
    fc.assert(
      fc.property(boardArb, (b) => {
        const id = computeBoardId(b);
        expect(id).toMatch(/^[0-9a-f]{8}$/);
        expect(computeBoardId(b)).toBe(id);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('随机板：打乱元件与焊盘顺序结果不变', () => {
    fc.assert(
      fc.property(
        boardArb,
        fc.infiniteStream(fc.nat()),
        (b, stream) => {
          const it = stream[Symbol.iterator]();
          const shuffle = <T,>(arr: T[]): T[] => {
            const a = [...arr];
            for (let i = a.length - 1; i > 0; i--) {
              const j = (it.next().value as number) % (i + 1);
              [a[i], a[j]] = [a[j], a[i]];
            }
            return a;
          };
          const shuffled: Board = {
            ...b,
            components: shuffle(b.components).map((c) => ({ ...c, pads: shuffle(c.pads) })),
          };
          expect(computeBoardId(shuffled)).toBe(computeBoardId(b));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
