// 输入抽象接口（v2 需求 10.3）。
// 预览器与真机共用同一套上层逻辑，差异只在"角点怎么得到"：
//   - CornerInputProvider：只负责角点捏合与提示文字，由 PreviewInput / DeviceInput 实现；
//   - InputProvider：在 CornerInputProvider 之上增加 Next / Back / 选择焊盘 / 重新对齐事件，
//     由 InputService 统一实现（按钮在两种模式下相同，见设计文档 8 节）。
// 本文件只含类型与常量，不引用 Lens 运行时对象。

import { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { PinchHit } from '../../logic/alignment';
import { InputMode } from '../../logic/inputMode';
import { PadRef } from '../../logic/types';

/** 真机射线未命中真实表面时给用户的提示（需求 10.6） */
export const NO_SURFACE_MESSAGE = 'No surface found, move closer';

/** 角点输入源：预览器与真机各一种实现 */
export interface CornerInputProvider {
  readonly mode: InputMode;
  /** 一次有效的角点捏合；点与法线均为世界坐标，单位厘米 */
  readonly onCornerPinch: PublicApi<PinchHit>;
  /** 需要显示给用户的一行提示（例如未命中表面） */
  readonly onMessage: PublicApi<string>;
  /** 启用 / 停用该输入源（停用时不产生任何事件，并释放底层会话） */
  setEnabled(enabled: boolean): void;
}

/** 对外统一的输入接口（需求 10.3） */
export interface InputProvider extends CornerInputProvider {
  readonly onNext: PublicApi<void>;
  readonly onBack: PublicApi<void>;
  readonly onSelectPad: PublicApi<PadRef>;
  readonly onRealign: PublicApi<void>;
}
