// Feature: soldersight-ar-assistant, Property 6: 缺失提示条目时降级
// **Validates: Requirements 8.4**
import * as fc from 'fast-check';
import { resolveTip } from '../../Assets/SolderSight/logic/tipResolver';
import { Component, ComponentType, COMPONENT_TYPES, TIP_SHAPES, TipEntry, Tips } from '../../Assets/SolderSight/logic/types';

/** 随机提示条目 */
const tipEntryArb: fc.Arbitrary<TipEntry> = fc.record({
  temp_c: fc.integer({ min: 250, max: 400 }),
  tip: fc.constantFrom(...TIP_SHAPES),
  points: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { minLength: 0, maxLength: 5 }),
  polarity_note: fc.option(fc.string({ minLength: 1, maxLength: 20 }), { nil: undefined }),
});

/** 随机元件（位号、数值为非空字符串） */
const componentArb: fc.Arbitrary<Component> = fc
  .record({
    ref: fc.stringMatching(/^[A-Z]{1,2}[0-9]{1,3}$/),
    value: fc.string({ minLength: 1, maxLength: 12 }),
    type: fc.constantFrom<ComponentType>(...COMPONENT_TYPES),
  })
  .map(({ ref, value, type }) => ({
    ref,
    value,
    footprint: 'R_0603',
    type,
    group: 1,
    center: { u: 0.5, v: 0.5 },
    rotation: 0,
    pads: [{ id: '1', u: 0.5, v: 0.5, w_mm: 0.9, h_mm: 0.6 }],
  }));

/** 元件 + 缺少该元件类型条目的 Tips（其他类型条目随机存在） */
const caseArb = componentArb.chain((component) =>
  fc
    .record(
      Object.fromEntries(
        COMPONENT_TYPES.filter((t) => t !== component.type).map((t) => [
          t,
          fc.option(tipEntryArb, { nil: undefined }),
        ]),
      ) as Record<string, fc.Arbitrary<TipEntry | undefined>>,
    )
    .map((others) => {
      const tips: Tips = {};
      for (const [k, v] of Object.entries(others)) {
        if (v) tips[k as ComponentType] = v;
      }
      return { component, tips };
    }),
);

describe('Property 6: 缺失提示条目时降级', () => {
  it('缺失条目时仍包含位号与数值，并返回缺失的类型名', () => {
    fc.assert(
      fc.property(caseArb, ({ component, tips }) => {
        const result = resolveTip(component, tips);
        expect(result.lines).toContain(`${component.ref} ${component.value}`);
        expect(result.lines.join('\n')).toContain(component.ref);
        expect(result.lines.join('\n')).toContain(component.value);
        expect(result.missingType).toBe(component.type);
      }),
      { numRuns: 100 },
    );
  });

  it('条目存在时不返回 missingType（对照）', () => {
    fc.assert(
      fc.property(componentArb, tipEntryArb, (component, entry) => {
        const result = resolveTip(component, { [component.type]: entry });
        expect(result.missingType).toBeUndefined();
      }),
      { numRuns: 100 },
    );
  });
});
