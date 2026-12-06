import { resolveInputMode, ModeOverride } from '../Assets/SolderSight/logic/inputMode';
import {
  PAD_STYLES,
  DEFAULT_TEXT_HEIGHT_MM,
  effectiveTextHeightMm,
  labelOffsetMm,
  minTextHeightMm,
  sanitizeReadingDistance,
} from '../Assets/SolderSight/logic/readability';

const angularDeg = (hMm: number, dM: number): number =>
  (2 * Math.atan(hMm / 2000 / dM) * 180) / Math.PI;

describe('resolveInputMode', () => {
  const cases: Array<[boolean, ModeOverride, string]> = [
    [true, 'auto', 'preview'],
    [false, 'auto', 'device'],
    [true, 'device', 'device'],
    [false, 'preview', 'preview'],
    [true, 'preview', 'preview'],
    [false, 'device', 'device'],
  ];
  it.each(cases)('isEditor=%s override=%s -> %s', (e, o, expected) => {
    expect(resolveInputMode(e, o)).toBe(expected);
  });
});

describe('readability', () => {
  it('0.42 m 处最小字高约 4.4 mm，默认 5 mm 角尺寸不低于 0.6°', () => {
    expect(minTextHeightMm(0.42)).toBeCloseTo(4.4, 2);
    expect(angularDeg(DEFAULT_TEXT_HEIGHT_MM, 0.42)).toBeGreaterThanOrEqual(0.6);
  });
  it('0.8 m 处最小字高约 8.4 mm，且有效字高不低于下限', () => {
    expect(minTextHeightMm(0.8)).toBeCloseTo(8.4, 1);
    expect(angularDeg(effectiveTextHeightMm(0.8), 0.8)).toBeGreaterThanOrEqual(0.6);
  });
  it('非法距离回退 0.42', () => {
    expect(sanitizeReadingDistance(NaN)).toBe(0.42);
    expect(sanitizeReadingDistance(0.1)).toBe(0.42);
    expect(sanitizeReadingDistance(2)).toBe(0.42);
    expect(sanitizeReadingDistance(0.5)).toBe(0.5);
  });
  it('PAD_STYLES 颜色亮度与线宽满足设计', () => {
    for (const s of Object.values(PAD_STYLES)) {
      expect(Math.max(...s.rgb)).toBeGreaterThanOrEqual(0.6);
    }
    expect(PAD_STYLES.current.lineMm).toBeGreaterThanOrEqual(0.6);
    expect(PAD_STYLES.pending.lineMm).toBeGreaterThanOrEqual(0.3);
  });
  it('labelOffsetMm：容得下为 (0,0)，容不下时移到焊盘外且不超过 6 mm', () => {
    expect(labelOffsetMm(8, 6, 5, 6)).toEqual({ dx: 0, dy: 0 });
    const o = labelOffsetMm(0.9, 0.95, 5, 8);
    expect(Math.hypot(o.dx, o.dy)).toBeLessThanOrEqual(6);
    expect(Math.abs(o.dy) >= 0.95 / 2 + 5 / 2 || Math.abs(o.dx) >= 0.9 / 2 + 8 / 2).toBe(true);
  });
});
