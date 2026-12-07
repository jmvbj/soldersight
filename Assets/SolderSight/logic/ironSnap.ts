// 烙铁吸附判定（IronSnap）：纯逻辑，无 Lens Studio 依赖
// 对应任务 28.1、需求 6.1、6.2、11.1
//
// 背景：预览器里用鼠标拖虚拟烙铁，视角与深度难以判断，烙铁尖看似在焊盘上、实际悬在板面上方，
// 三维距离超出停留容差，停留判定无法触发。吸附：烙铁尖进入焊盘附近后，把烙铁尖放到焊盘中心的板面高度。
//
// 判定带迟滞（防抖动）：
//   进入：水平距离 <= enterHorizMm 且高度 <= enterHeightMm
//   退出：水平距离 >  exitHorizMm  或高度 >  exitHeightMm
// 已吸附时，只要还在退出范围内就继续保持当前焊盘（即使别的焊盘更近），避免密集焊盘间来回跳。

/** 吸附候选焊盘：key 唯一标识焊盘，xMm / yMm 为板面毫米坐标（与 TipState 同一坐标系） */
export interface SnapCandidate {
  key: string;
  xMm: number;
  yMm: number;
}

/** 吸附参数（毫米） */
export interface SnapParams {
  enterHorizMm: number;
  enterHeightMm: number;
  exitHorizMm: number;
  exitHeightMm: number;
}

/** 吸附判定结果；snapped 为 true 时 target 非 null */
export interface SnapResult {
  snapped: boolean;
  target: SnapCandidate | null;
}

export const DEFAULT_SNAP_PARAMS: SnapParams = {
  enterHorizMm: 4,
  enterHeightMm: 40,
  exitHorizMm: 6,
  exitHeightMm: 60,
};

const NO_SNAP: SnapResult = { snapped: false, target: null };

/** 参数兜底：非有限或为负的取默认值；退出范围不小于进入范围（否则迟滞失效会抖动） */
export function sanitizeSnapParams(p: SnapParams): SnapParams {
  const pick = (v: number, d: number): number => (Number.isFinite(v) && v >= 0 ? v : d);
  const enterHorizMm = pick(p.enterHorizMm, DEFAULT_SNAP_PARAMS.enterHorizMm);
  const enterHeightMm = pick(p.enterHeightMm, DEFAULT_SNAP_PARAMS.enterHeightMm);
  const exitHorizMm = Math.max(pick(p.exitHorizMm, DEFAULT_SNAP_PARAMS.exitHorizMm), enterHorizMm);
  const exitHeightMm = Math.max(pick(p.exitHeightMm, DEFAULT_SNAP_PARAMS.exitHeightMm), enterHeightMm);
  return { enterHorizMm, enterHeightMm, exitHorizMm, exitHeightMm };
}

function horizDist(tipXmm: number, tipYmm: number, c: SnapCandidate): number {
  const dx = tipXmm - c.xMm;
  const dy = tipYmm - c.yMm;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * 吸附判定（纯函数，不修改入参）。
 * @param tipXmm 烙铁尖板面 x（毫米）。注意：必须是"未吸附时本应在的位置"，见 VirtualIronBehavior 说明
 * @param tipYmm 烙铁尖板面 y（毫米）
 * @param heightMm 烙铁尖离板面高度（毫米，板上方为正）
 * @param candidates 候选焊盘：新手模式只含当前目标；老手模式为全部未完成焊盘
 * @param currentKey 当前已吸附的焊盘 key，未吸附传 null
 * @param params 吸附参数，缺省用默认值
 */
export function decideSnap(
  tipXmm: number,
  tipYmm: number,
  heightMm: number,
  candidates: SnapCandidate[],
  currentKey: string | null,
  params: SnapParams = DEFAULT_SNAP_PARAMS,
): SnapResult {
  if (!Number.isFinite(tipXmm + tipYmm + heightMm) || candidates.length === 0) return NO_SNAP;
  const p = sanitizeSnapParams(params);

  // 已吸附：仍在退出范围内则保持
  if (currentKey !== null) {
    for (const c of candidates) {
      if (c.key !== currentKey) continue;
      if (horizDist(tipXmm, tipYmm, c) <= p.exitHorizMm && heightMm <= p.exitHeightMm) {
        return { snapped: true, target: c };
      }
      break;
    }
  }

  // 未吸附（或已退出）：在进入范围内取水平距离最近者
  let best: SnapCandidate | null = null;
  let bestD = Infinity;
  if (heightMm <= p.enterHeightMm) {
    for (const c of candidates) {
      if (!Number.isFinite(c.xMm + c.yMm)) continue;
      const d = horizDist(tipXmm, tipYmm, c);
      if (d <= p.enterHorizMm && d < bestD) {
        best = c;
        bestD = d;
      }
    }
  }
  return best === null ? NO_SNAP : { snapped: true, target: best };
}
