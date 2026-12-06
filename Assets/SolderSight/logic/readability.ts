// 可读性与焊盘样式（纯逻辑，不依赖 Lens Studio）
// 依据：设计文档第 7 节。文字可读性由角尺寸决定，而非绝对尺寸。

import { PadState } from './types';

/** 文字最小角尺寸（度），来自眼镜排版研究的正文下限 */
export const MIN_ANGULAR_DEG = 0.6;
/** 默认观看距离（米） */
export const DEFAULT_READING_DISTANCE_M = 0.42;
/** 观看距离合法范围（米） */
export const MIN_READING_DISTANCE_M = 0.3;
export const MAX_READING_DISTANCE_M = 0.8;
/** 数值文字默认高度（毫米），0.42 m 处约 0.68°，比下限 4.4 mm 留约 14% 余量 */
export const DEFAULT_TEXT_HEIGHT_MM = 5;
/** 标签与焊盘中心的最大距离（毫米） */
export const MAX_LABEL_OFFSET_MM = 6;
/** 标签与焊盘边缘的间隙（毫米） */
export const LABEL_GAP_MM = 0.2;

/** 观看距离净化：非有限或超出 0.30~0.80 回退 0.42（调用方负责记录日志） */
export function sanitizeReadingDistance(m: number): number {
  if (typeof m !== 'number' || !Number.isFinite(m)) {
    return DEFAULT_READING_DISTANCE_M;
  }
  if (m < MIN_READING_DISTANCE_M || m > MAX_READING_DISTANCE_M) {
    return DEFAULT_READING_DISTANCE_M;
  }
  return m;
}

/** 给定距离下满足角尺寸下限的最小文字高度（毫米）：2·d·tan(deg/2)·1000 */
export function minTextHeightMm(distanceM: number, deg: number = MIN_ANGULAR_DEG): number {
  const rad = (deg * Math.PI) / 180;
  return 2 * distanceM * Math.tan(rad / 2) * 1000;
}

/**
 * 实际使用的文字高度（毫米）：max(请求值, 最小值)。
 * 距离先经 sanitizeReadingDistance 净化；最小值向上取整到 1e-4 mm，避免浮点误差使角尺寸略低于 0.6°。
 */
export function effectiveTextHeightMm(
  distanceM: number,
  requestedMm: number = DEFAULT_TEXT_HEIGHT_MM
): number {
  const d = sanitizeReadingDistance(distanceM);
  const min = Math.ceil(minTextHeightMm(d) * 1e4) / 1e4;
  const req = typeof requestedMm === 'number' && Number.isFinite(requestedMm) ? requestedMm : 0;
  return Math.max(req, min);
}

/**
 * 标签偏移（毫米，板面坐标：dx 向右，dy 向下即 v 增大方向；负 dy 表示在焊盘上方）。
 * 焊盘容得下文字时为 (0,0)；否则放到焊盘外侧，在"正上方"与"正右方"中选中心距更近者，
 * 与焊盘边缘留 LABEL_GAP_MM 间隙，因此文字与焊盘区域不重叠。
 * 中心距不超过 6 mm 的前提：焊盘与文字尺寸在合理范围（如焊盘 ≤ 3 mm、字高 ≤ 5.x mm、字宽 ≤ 约 12 mm）。
 */
export function labelOffsetMm(
  padW: number,
  padH: number,
  textH: number,
  textW: number
): { dx: number; dy: number } {
  if (textW <= padW && textH <= padH) {
    return { dx: 0, dy: 0 };
  }
  const vertical = padH / 2 + textH / 2 + LABEL_GAP_MM;
  const horizontal = padW / 2 + textW / 2 + LABEL_GAP_MM;
  if (vertical <= horizontal) {
    return { dx: 0, dy: -vertical };
  }
  return { dx: horizontal, dy: 0 };
}

/** 焊盘样式 */
export interface PadStyle {
  /** 亮色 RGB（0~1），加色显示下黑色不可见，故最大分量均 ≥ 0.6 */
  rgb: [number, number, number];
  /** 描边线宽（毫米）；0 表示不描边 */
  lineMm: number;
  /** 实心圆点直径（毫米）；0 表示无圆点 */
  dotMm: number;
  /** 脉动频率（Hz）；0 表示不脉动 */
  pulseHz: number;
  /** 脉动亮度范围 [min, max]；不脉动时为 [1, 1] */
  pulseRange: [number, number];
}

/** 三种状态的样式：用线宽与形状区分状态，不用明暗 */
export const PAD_STYLES: Record<PadState, PadStyle> = {
  pending: { rgb: [1.0, 0.85, 0.2], lineMm: 0.3, dotMm: 0, pulseHz: 0, pulseRange: [1, 1] },
  current: { rgb: [0.2, 1.0, 1.0], lineMm: 0.6, dotMm: 0, pulseHz: 1, pulseRange: [0.6, 1.0] },
  done: { rgb: [0.3, 1.0, 0.4], lineMm: 0, dotMm: 1, pulseHz: 0, pulseRange: [1, 1] },
};
