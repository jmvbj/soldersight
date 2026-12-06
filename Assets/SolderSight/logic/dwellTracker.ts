// 停留计时（DwellTracker）：纯逻辑，无 Lens Studio 依赖
// 对应需求 6.3、6.4、6.5；设计文档「纯逻辑模块接口」中的 tickDwell
import { Dwell } from './types';

/** 默认停留阈值（秒） */
export const DEFAULT_DWELL_THRESHOLD_S = 1.5;

/** 浮点累加误差容限，避免 0.1 * 15 之类累加后差一点达不到阈值 */
const EPSILON = 1e-9;

/** 创建初始停留状态 */
export function createDwell(): Dwell {
  return { elapsed: 0 };
}

/**
 * 推进一帧停留计时（不可变更新，不修改入参）。
 * - 距离在容差内（distMm <= toleranceMm）：累加 dt；
 * - 距离超出容差：清零。烙铁离开板面时调用方传入 Infinity，同样按超出处理；
 * - 距离、容差为 NaN 或容差为负，一律视为不在范围内并清零；
 * - dt 非有限或为负时不累加（保持当前累计，距离判定仍有效）；
 * - 累计达到阈值时返回 completed = true，并将 elapsed 清零，
 *   避免调用方在下一帧重复触发完成。
 *
 * @param d 当前停留状态
 * @param dt 本帧时间步长（秒）
 * @param distMm Iron_Tip 到目标焊盘中心的距离（毫米），离开板面传 Infinity
 * @param toleranceMm 容差（毫米）
 * @param thresholdS 完成阈值（秒），默认 1.5
 */
export function tickDwell(
  d: Dwell,
  dt: number,
  distMm: number,
  toleranceMm: number,
  thresholdS: number = DEFAULT_DWELL_THRESHOLD_S,
): { dwell: Dwell; completed: boolean } {
  const inRange =
    Number.isFinite(toleranceMm) &&
    toleranceMm >= 0 &&
    !Number.isNaN(distMm) &&
    distMm <= toleranceMm;

  // 超出容差（含离开板面）：清零
  if (!inRange) {
    return { dwell: { elapsed: 0 }, completed: false };
  }

  // 非法的时间步长不累加
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const elapsed = d.elapsed + step;

  if (elapsed + EPSILON >= thresholdS) {
    return { dwell: { elapsed: 0 }, completed: true };
  }
  return { dwell: { elapsed }, completed: false };
}
