// 对齐流程状态机（纯逻辑，不依赖 Lens API）
import { AlignFailure, AlignmentPose, PinchHit, poseFromCorners } from './alignment';

export type FlowState =
  | { kind: 'await_first' }
  | { kind: 'await_second'; first: PinchHit }
  | { kind: 'aligned'; pose: AlignmentPose };

export type FlowEvent =
  | { type: 'pinch'; hit: PinchHit }
  | { type: 'realign' }
  | { type: 'restore'; pose: AlignmentPose };

export interface FlowResult {
  state: FlowState;
  message: string;
  failure?: AlignFailure;
}

export const MSG_FIRST = 'Pinch corner 1 (top-left)';
export const MSG_SECOND = 'Pinch the opposite corner';
export const MSG_ALIGNED = 'Board aligned';

function failureMessage(reason: AlignFailure, ratio?: number): string {
  const r = ratio === undefined ? '' : ` (ratio ${ratio.toFixed(2)})`;
  switch (reason) {
    case 'too_small':
      return `Corners too close${r}. Pinch corner 1 again`;
    case 'too_large':
      return `Corners too far apart${r}. Pinch corner 1 again`;
    case 'points_too_close':
      return 'Points too close together. Pinch corner 1 again';
    case 'not_same_plane':
      return 'Points not on the same surface. Pinch corner 1 again';
    default:
      return 'Invalid pinch. Pinch corner 1 again';
  }
}

/**
 * 对齐流程单步转移。失败时回到 await_first 并给出含原因（和比值）的提示。
 * @param w 板宽（毫米）
 * @param h 板高（毫米）
 */
export function stepFlow(s: FlowState, e: FlowEvent, w: number, h: number): FlowResult {
  switch (e.type) {
    case 'realign':
      return { state: { kind: 'await_first' }, message: MSG_FIRST };
    case 'restore':
      return { state: { kind: 'aligned', pose: e.pose }, message: MSG_ALIGNED };
    case 'pinch': {
      if (s.kind === 'aligned') {
        return { state: s, message: MSG_ALIGNED };
      }
      if (s.kind === 'await_first') {
        return { state: { kind: 'await_second', first: e.hit }, message: MSG_SECOND };
      }
      const res = poseFromCorners(s.first, e.hit, w, h);
      // Lens Studio 编译未开启严格空检查，布尔判别联合不会自动收窄，这里显式断言
      if (res.ok === true) {
        return { state: { kind: 'aligned', pose: (res as { ok: true; pose: AlignmentPose }).pose }, message: MSG_ALIGNED };
      }
      const bad = res as { ok: false; reason: AlignFailure; ratio?: number };
      return {
        state: { kind: 'await_first' },
        message: failureMessage(bad.reason, bad.ratio),
        failure: bad.reason,
      };
    }
    default:
      return { state: s, message: '' };
  }
}
