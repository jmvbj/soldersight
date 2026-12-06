// Feature: soldersight-ar-assistant, Property 5: 提示卡内容完整
// **Validates: Requirements 7.2, 7.3, 8.1**
import * as fc from 'fast-check';
import { resolveTip } from '../../Assets/SolderSight/logic/tipResolver';
import { COMPONENT_TYPES, Component, ComponentType, TIP_SHAPES, TipEntry, Tips } from '../../Assets/SolderSight/logic/types';

const textArb = fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim().length > 0);

const typeArb: fc.Arbitrary<ComponentType> = fc.constantFrom(...COMPONENT_TYPES);

/** 生成元件，类型任意 */
const componentArb: fc.Arbitrary<Component> = fc.record({
  ref: textArb,
  value: textArb,
  footprint: fc.constant('R_0603'),
  type: typeArb,
  group: fc.integer({ min: 1, max: 5 }),
  center: fc.constant({ u: 0.5, v: 0.5 }),
  rotation: fc.constantFrom(0, 90, 180, 270),
  pads: fc.constant([]),
});

/** 生成条目；diode_esd 类型必带极性说明 */
const entryArb = (withPolarity: boolean): fc.Arbitrary<TipEntry> =>
  fc.record({
    temp_c: fc.integer({ min: 200, max: 450 }),
    tip: fc.constantFrom(...TIP_SHAPES),
    points: fc.array(textArb, { minLength: 1, maxLength: 5 }),
    polarity_note: withPolarity ? textArb : fc.option(textArb, { nil: undefined }),
  });

/** 生成元件及含该类型条目的 Tips_Data（可含其他类型的干扰条目） */
const caseArb = componentArb.chain((component) =>
  fc
    .tuple(
      entryArb(component.type === 'diode_esd'),
      fc.array(fc.tuple(typeArb, entryArb(false)), { maxLength: 4 }),
    )
    .map(([entry, others]) => {
      const tips: Tips = {};
      for (const [t, e] of others) tips[t] = e;
      tips[component.type] = entry;
      return { component, tips, entry };
    }),
);

describe('Property 5: 提示卡内容完整', () => {
  it('结果包含位号、数值、烙铁温度、烙铁头与全部要点；diode_esd 另含极性说明', () => {
    fc.assert(
      fc.property(caseArb, ({ component, tips, entry }) => {
        const result = resolveTip(component, tips);
        const text = result.lines.join('\n');

        expect(result.missingType).toBeUndefined();
        expect(text).toContain(component.ref);
        expect(text).toContain(component.value);
        expect(text).toContain(String(entry.temp_c));
        expect(text).toContain(entry.tip);
        for (const p of entry.points) {
          expect(result.lines).toContain(p);
        }
        if (component.type === 'diode_esd') {
          expect(text).toContain(entry.polarity_note as string);
        }
      }),
      { numRuns: 200 },
    );
  });
});
