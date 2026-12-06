// Feature: soldersight-ar-assistant, Property 7: 停留计时与清零
// **Validates: Requirements 6.3, 6.4, 6.5**
import * as fc from 'fast-check';
import { createDwell, DEFAULT_DWELL_THRESHOLD_S, tickDwell } from '../../Assets/SolderSight/logic/dwellTracker';

const NUM_RUNS = 200;
const TOLERANCE_MM = 0.5;
const EPS = 1e-9;

/** 单步输入：dt 为正的时间步长；inRange 表示距离是否在容差内；offBoard 表示距离为 Infinity */
type Step = { dt: number; kind: 'in' | 'out' | 'inf' };

const dtArb = fc.double({ min: 0.01, max: 0.5, noNaN: true });
const inStepArb: fc.Arbitrary<Step> = dtArb.map((dt) => ({ dt, kind: 'in' as const }));
const stepArb: fc.Arbitrary<Step> = fc.record({
  dt: dtArb,
  kind: fc.constantFrom<'in' | 'out' | 'inf'>('in', 'in', 'in', 'out', 'inf'),
});

/** 根据步骤类型生成距离 */
function distOf(s: Step): number {
  if (s.kind === 'in') return TOLERANCE_MM * 0.5;
  if (s.kind === 'out') return TOLERANCE_MM + 0.1;
  return Infinity;
}

describe('Property 7: 停留计时与清零', () => {
  it('距离始终在容差内：累计达到 1.5 秒时才完成，且完成后 elapsed 清零', () => {
    fc.assert(
      fc.property(fc.array(inStepArb, { minLength: 1, maxLength: 80 }), (steps) => {
        let d = createDwell();
        let ref = 0; // 参考模型的累计时间
        for (const s of steps) {
          ref += s.dt;
          const r = tickDwell(d, s.dt, distOf(s), TOLERANCE_MM);
          if (ref + EPS >= DEFAULT_DWELL_THRESHOLD_S) {
            expect(r.completed).toBe(true);
            expect(r.dwell.elapsed).toBe(0);
            ref = 0;
          } else {
            expect(r.completed).toBe(false);
            expect(r.dwell.elapsed).toBeCloseTo(ref, 9);
          }
          d = r.dwell;
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('任意距离序列：超出容差（含 Infinity）立即清零，重新累计满 1.5 秒前不会完成', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 80 }), (steps) => {
        let d = createDwell();
        let ref = 0;
        for (const s of steps) {
          const r = tickDwell(d, s.dt, distOf(s), TOLERANCE_MM);
          if (s.kind !== 'in') {
            // 超出容差：清零且不完成
            ref = 0;
            expect(r.dwell.elapsed).toBe(0);
            expect(r.completed).toBe(false);
          } else {
            ref += s.dt;
            if (ref + EPS >= DEFAULT_DWELL_THRESHOLD_S) {
              expect(r.completed).toBe(true);
              expect(r.dwell.elapsed).toBe(0);
              ref = 0;
            } else {
              // 自上次清零以来累计不足阈值，不得完成
              expect(r.completed).toBe(false);
              expect(r.dwell.elapsed).toBeCloseTo(ref, 9);
            }
          }
          d = r.dwell;
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('累计中途出现一次超出容差后，之前的累计不再计入', () => {
    fc.assert(
      fc.property(
        fc.array(inStepArb, { minLength: 1, maxLength: 20 }),
        fc.constantFrom<'out' | 'inf'>('out', 'inf'),
        fc.array(inStepArb, { minLength: 1, maxLength: 20 }),
        (before, breakKind, after) => {
          let d = createDwell();
          for (const s of before) {
            d = tickDwell(d, s.dt, distOf(s), TOLERANCE_MM).dwell;
          }
          const brk = tickDwell(d, 0.1, breakKind === 'out' ? TOLERANCE_MM + 0.1 : Infinity, TOLERANCE_MM);
          expect(brk.dwell.elapsed).toBe(0);
          expect(brk.completed).toBe(false);

          // 清零后只依据 after 序列：在其累计和达到阈值前不得完成
          d = brk.dwell;
          let sum = 0;
          for (const s of after) {
            sum += s.dt;
            const r = tickDwell(d, s.dt, distOf(s), TOLERANCE_MM);
            if (sum + EPS >= DEFAULT_DWELL_THRESHOLD_S) {
              expect(r.completed).toBe(true);
              break;
            }
            expect(r.completed).toBe(false);
            d = r.dwell;
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
