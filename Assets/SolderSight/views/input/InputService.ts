// InputService：输入模式选择入口与统一的 InputProvider（v2 需求 10.1~10.3）。
//
// 模式判别：global.deviceInfoSystem.isEditor()（Support/StudioLib.d.ts 行 15226；
//   specs-camera / specs-custom-locations 技能同样用它区分编辑器与真机）经 logic/inputMode.resolveInputMode
//   与 @input inputModeOverride（auto / preview / device）得到 'preview' | 'device'。
//   该全局缺失或调用抛错时按 false（真机）处理并记日志。
// 行为：只启用与模式对应的角点输入源（PreviewInput 或 DeviceInput），另一个被停用；
//   两者的 onCornerPinch / onMessage 由本组件转发，使用者只需订阅本组件。
// 按钮：Next / Back / Re-align 的 @input 为可选 SceneObject，用
//   IK.InteractionManager.getInteractableBySceneObject(obj)（specs-interaction-recipes/SKILL.md
//   「Binding to another object's Interactable」）取其 Interactable，以 onTriggerEnd 作为"点击"。
//   该技能说明首帧可能取不到，因此在 UpdateEvent 中重试，超过 MAX_BIND_FRAMES 帧仍未绑定则记日志放弃。
//   按钮节点本身与场景接线属于任务 11.2 / 14.2；未连接的按钮跳过，不报错。
//   也可由其它脚本直接调用 emitNext / emitBack / emitRealign / emitSelectPad。

import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { IK } from 'InteractionKit.lspkg/IK';
import { Interactable } from 'InteractionKit.lspkg/Components/Interaction/Interactable/Interactable';
import { PinchHit } from '../../logic/alignment';
import { InputMode, ModeOverride, resolveInputMode } from '../../logic/inputMode';
import { PadRef } from '../../logic/types';
import { CornerInputProvider, InputProvider } from './InputProvider';
import { PreviewInput } from './PreviewInput';
import { DeviceInput } from './DeviceInput';

const TAG = 'InputService';
/** 按钮绑定重试的最大帧数 */
const MAX_BIND_FRAMES = 300;

/** 把任意字符串规范为 ModeOverride，非法值回退 auto 并记日志 */
export function parseModeOverride(raw: string): ModeOverride {
  const v = (raw === undefined || raw === null ? '' : String(raw)).trim().toLowerCase();
  if (v === 'preview' || v === 'device' || v === 'auto') {
    return v;
  }
  if (v !== '') {
    print('[' + TAG + '] 警告：inputModeOverride="' + raw + '" 非法，按 auto 处理');
  }
  return 'auto';
}

/** 读取 global.deviceInfoSystem.isEditor()；全局缺失或抛错时返回 false 并记日志 */
export function detectIsEditor(): boolean {
  try {
    const info = global.deviceInfoSystem;
    if (info === undefined || info === null || typeof info.isEditor !== 'function') {
      print('[' + TAG + '] 警告：global.deviceInfoSystem.isEditor 不可用，按真机处理');
      return false;
    }
    return info.isEditor() === true;
  } catch (e) {
    print('[' + TAG + '] 警告：读取 isEditor() 失败，按真机处理：' + String(e));
    return false;
  }
}

@component
export class InputService extends BaseScriptComponent implements InputProvider {
  @input
  @hint('输入模式覆盖：auto（按 isEditor 判别）/ preview / device')
  inputModeOverride: string = 'auto';

  @input
  @allowUndefined
  @hint('预览器角点输入源（任务 11.2 在场景连接）')
  previewInput: PreviewInput;

  @input
  @allowUndefined
  @hint('真机角点输入源（任务 11.2 在场景连接）')
  deviceInput: DeviceInput;

  @input
  @allowUndefined
  @hint('可选：Next 按钮节点（需带 IK Interactable）')
  nextButton: SceneObject;

  @input
  @allowUndefined
  @hint('可选：Back 按钮节点（需带 IK Interactable）')
  backButton: SceneObject;

  @input
  @allowUndefined
  @hint('可选：Re-align 按钮节点（需带 IK Interactable）')
  realignButton: SceneObject;

  @input
  @hint('仅调试：输出模式判别结果与按钮绑定日志（默认关）')
  debugLog: boolean = false;

  private resolvedMode: InputMode = 'device';
  get mode(): InputMode {
    return this.resolvedMode;
  }

  private readonly cornerEvent: Event<PinchHit> = new Event<PinchHit>();
  readonly onCornerPinch: PublicApi<PinchHit> = this.cornerEvent.publicApi();
  private readonly messageEvent: Event<string> = new Event<string>();
  readonly onMessage: PublicApi<string> = this.messageEvent.publicApi();
  private readonly nextEvent: Event<void> = new Event<void>();
  readonly onNext: PublicApi<void> = this.nextEvent.publicApi();
  private readonly backEvent: Event<void> = new Event<void>();
  readonly onBack: PublicApi<void> = this.backEvent.publicApi();
  private readonly selectEvent: Event<PadRef> = new Event<PadRef>();
  readonly onSelectPad: PublicApi<PadRef> = this.selectEvent.publicApi();
  private readonly realignEvent: Event<void> = new Event<void>();
  readonly onRealign: PublicApi<void> = this.realignEvent.publicApi();

  private inputEnabled: boolean = true;
  private active: CornerInputProvider | null = null;
  private pendingButtons: Array<{ name: string; obj: SceneObject; fire: () => void }> = [];
  private bindFrames: number = 0;

  onAwake(): void {
    // 模式与 IK 订阅都在 OnStartEvent 之后处理
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => this.retryButtons());
  }

  private onStart(): void {
    const override = parseModeOverride(this.inputModeOverride);
    const isEditor = detectIsEditor();
    this.resolvedMode = resolveInputMode(isEditor, override);
    print('[' + TAG + '] 输入模式：' + this.resolvedMode + '（isEditor=' + isEditor + '，override=' + override + '）');

    const preview: CornerInputProvider | null = isNull(this.previewInput) ? null : this.previewInput;
    const device: CornerInputProvider | null = isNull(this.deviceInput) ? null : this.deviceInput;
    const chosen = this.resolvedMode === 'preview' ? preview : device;
    const other = this.resolvedMode === 'preview' ? device : preview;
    if (other !== null) other.setEnabled(false);
    if (chosen === null) {
      print('[' + TAG + '] 错误：模式 ' + this.resolvedMode + ' 对应的输入源未连接，将没有角点输入');
    } else {
      chosen.setEnabled(this.inputEnabled);
      chosen.onCornerPinch.add((hit) => {
        if (this.inputEnabled) this.cornerEvent.invoke(hit);
      });
      chosen.onMessage.add((msg) => {
        if (this.inputEnabled) this.messageEvent.invoke(msg);
      });
      this.active = chosen;
    }

    this.queueButton('Next', this.nextButton, () => this.emitNext());
    this.queueButton('Back', this.backButton, () => this.emitBack());
    this.queueButton('Re-align', this.realignButton, () => this.emitRealign());
  }

  setEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (this.active !== null) this.active.setEnabled(enabled);
  }

  emitNext(): void {
    if (this.inputEnabled) this.nextEvent.invoke();
  }
  emitBack(): void {
    if (this.inputEnabled) this.backEvent.invoke();
  }
  emitRealign(): void {
    if (this.inputEnabled) this.realignEvent.invoke();
  }
  emitSelectPad(pad: PadRef): void {
    if (this.inputEnabled) this.selectEvent.invoke(pad);
  }

  private queueButton(name: string, obj: SceneObject, fire: () => void): void {
    if (isNull(obj)) return; // 未连接：跳过
    this.pendingButtons.push({ name, obj, fire });
  }

  /** 在 UpdateEvent 中重试绑定按钮的 Interactable，直到全部绑定或超过帧数上限 */
  private retryButtons(): void {
    if (this.pendingButtons.length === 0) return;
    this.bindFrames++;
    const remaining: Array<{ name: string; obj: SceneObject; fire: () => void }> = [];
    for (const b of this.pendingButtons) {
      let interactable: Interactable | null = null;
      try {
        interactable = IK.InteractionManager.getInteractableBySceneObject(b.obj);
      } catch (e) {
        print('[' + TAG + '] 警告：查找按钮 ' + b.name + ' 的 Interactable 失败：' + String(e));
      }
      if (interactable === null) {
        remaining.push(b);
        continue;
      }
      interactable.onTriggerEnd.add(() => b.fire());
      if (this.debugLog) print('[' + TAG + '] 已绑定按钮 ' + b.name);
    }
    this.pendingButtons = remaining;
    if (remaining.length > 0 && this.bindFrames >= MAX_BIND_FRAMES) {
      for (const b of remaining) {
        print('[' + TAG + '] 错误：按钮 ' + b.name + ' 在 ' + MAX_BIND_FRAMES + ' 帧内未找到 Interactable，已放弃绑定');
      }
      this.pendingButtons = [];
    }
  }
}
