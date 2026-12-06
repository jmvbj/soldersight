// InteractorPinchWatcher：监听 InteractionKit 交互器的"空间捏合"（未指向任何 Interactable 的捏合）。
// 依据 specs-interaction-recipes/SKILL.md「Free-space gesture」：
//   Interactor 自身的 onTriggerStart 无论是否指向目标都会触发，参数为被指向的 Interactable 或 null；
//   预览器中由 MouseInteractor 触发（鼠标点击），真机由 HandInteractor 触发（捏合），两者共用同一条代码路径。
// 约定：只处理参数为 null 的触发，避免捏合 Next / Back 等按钮时同时产生角点。
// IK 事件订阅需在 OnStartEvent 之后；交互器可能延迟创建，所以由调用方在 UpdateEvent 中反复 poll()，
// 每个交互器只绑定一次。

import { IK } from 'InteractionKit.lspkg/IK';
import {
  Interactor,
  InteractorInputType,
  InteractorTriggerType,
} from 'InteractionKit.lspkg/Core/Interactor/Interactor';

/** 世界空间射线（厘米） */
export interface WorldRay {
  start: vec3;
  end: vec3;
}

/**
 * 取交互器当前射线。startPoint / endPoint 任一为空、含非有限数值或长度过小时返回 null。
 * minLengthCm > 0 时把射线延长到至少该长度（方向不变）。
 */
export function rayFromInteractor(i: Interactor, minLengthCm: number): WorldRay | null {
  const s = i.startPoint;
  const e = i.endPoint;
  if (s === null || e === null || s === undefined || e === undefined) {
    return null;
  }
  const d = e.sub(s);
  const len = d.length;
  if (!isFinite(len) || !isFinite(s.x + s.y + s.z) || !(len > 1e-4)) {
    return null;
  }
  const target = Math.max(len, isFinite(minLengthCm) ? minLengthCm : 0);
  return { start: s, end: s.add(d.uniformScale(target / len)) };
}

export class InteractorPinchWatcher {
  private readonly bound: Set<Interactor> = new Set<Interactor>();
  private readonly unsubscribers: Array<() => void> = [];
  private enabled: boolean = true;

  constructor(
    private readonly tag: string,
    private readonly inputTypes: InteractorInputType,
    private readonly onFreePinch: (interactor: Interactor) => void,
  ) {}

  /** 启用 / 停用回调（停用后仍保持订阅，只是不再转发） */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  /** 绑定尚未绑定的交互器；必须在 OnStartEvent 之后调用（通常放在 UpdateEvent 中） */
  poll(): void {
    let list: Interactor[];
    try {
      list = IK.InteractionManager.getInteractorsByType(this.inputTypes);
    } catch (e) {
      print('[' + this.tag + '] 警告：读取 IK 交互器失败：' + String(e));
      return;
    }
    for (const interactor of list) {
      if (this.bound.has(interactor)) continue;
      this.bound.add(interactor);
      const unsub = interactor.onTriggerStart.add((target) => {
        if (!this.enabled) return;
        if (target !== null) return; // 指向了某个 Interactable（如按钮），不是空间捏合
        if (interactor.currentTrigger === InteractorTriggerType.Poke) return; // 戳点不算捏合
        try {
          this.onFreePinch(interactor);
        } catch (err) {
          print('[' + this.tag + '] 错误：处理空间捏合失败：' + String(err));
        }
      });
      this.unsubscribers.push(unsub);
    }
  }

  /** 取消全部订阅 */
  dispose(): void {
    for (const u of this.unsubscribers) {
      u();
    }
    this.unsubscribers.length = 0;
    this.bound.clear();
  }
}
