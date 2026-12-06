// ModeToggle：新手 / 老手模式开关（需求 5.1）
// 视觉决定以 devpost/design-brief.md 为准：板子旁边一个大开关，捏合即可切换；
//   - 使用 UIKit Switch：关 = Beginner（新手，默认），开 = Expert（老手）；
//   - 开关下方左右各一个英文标签 "Beginner" / "Expert"，当前模式的标签亮白、另一个变暗；
//   - 放在板子左侧，向用户方向倾斜，不遮挡板面、不与扫描按钮和烙铁重叠。
//
// 场景要求：
//   BoardRoot/ModeToggle   挂本脚本；位置与朝向在场景里调整（控件朝向本节点的 +Z，运行时子节点挂在其下）
//
// 对外接口：
//   onModeChanged    模式变化事件（add 订阅），参数为新的 Mode；仅在"用户操作导致模式真正变化"时触发
//   setMode(mode)    程序设置模式并同步开关外观；不触发 onModeChanged（任务 7.1 用它同步状态）
//   getMode()        当前模式
//   setVisible(v)    显示 / 隐藏整个控件（扫描完成前是否显示由任务 7.1 决定）
//   isVisible()      当前是否可见
//   本脚本不读取 StepController 状态，也不订阅任何其它模块。
//
// 调试：debugLogChanges 打开后每次变化都输出日志（默认关）。
//
// 生命周期：onAwake 只绑定事件；创建组件、订阅事件都在 OnStartEvent 之后。

import { Switch } from 'UIKit.lspkg/Scripts/Components/Switch/Switch';
import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Mode } from '../logic/types';

/** Text.size 与世界空间 em 高度（厘米）的换算：em = size / 43.886 */
const TEXT_SIZE_PER_CM = 43.886;
/** 标签文字高度（厘米） */
const LABEL_EM_CM = 0.8;
/** 标签渲染顺序，高于开关本体 */
const ORDER_LABEL = 60;
/** 标签与开关中心的垂直距离（厘米，向下为负） */
const LABEL_OFFSET_Y = -1.8;
/** 当前模式 / 非当前模式的标签颜色（浅色，加性显示下不依赖黑色） */
const COLOR_ACTIVE = new vec4(1, 1, 1, 1);
const COLOR_INACTIVE = new vec4(0.62, 0.68, 0.72, 1);
const COLOR_OUTLINE = new vec4(0.02, 0.05, 0.08, 1);

@component
export class ModeToggle extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint('可选：字体资源；留空使用默认字体')
  font: Font;

  @input
  @hint('开关宽度（厘米）')
  switchWidthCm: number = 6;

  @input
  @hint('开关高度（厘米）')
  switchHeightCm: number = 2.6;

  @input
  @hint('仅调试：每次模式变化都输出日志（默认关）')
  debugLogChanges: boolean = false;

  private readonly modeChangedEvent: Event<Mode> = new Event<Mode>();
  /** 模式变化事件；任务 7.1 的 MainController 订阅 */
  readonly onModeChanged: PublicApi<Mode> = this.modeChangedEvent.publicApi();

  private root: SceneObject | null = null;
  private sw: Switch | null = null;
  private beginnerText: Text | null = null;
  private expertText: Text | null = null;
  private mode: Mode = 'beginner';
  private visible: boolean = true;
  /** 程序设置期间置位，屏蔽开关回调，避免 setMode 重复触发事件 */
  private suppress: boolean = false;

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
  }

  private onStart(): void {
    try {
      const root = global.scene.createSceneObject('ModeToggleVisual');
      root.setParent(this.getSceneObject());

      const w = this.switchWidthCm > 0 ? this.switchWidthCm : 6;
      const h = this.switchHeightCm > 0 ? this.switchHeightCm : 2.6;

      const swObj = global.scene.createSceneObject('ModeSwitch');
      swObj.setParent(root);
      const sw = swObj.createComponent(Switch.getTypeName()) as Switch;
      sw.size = new vec3(w, h, 1);
      sw.initialize();
      sw.onFinished.add(() => this.onSwitchFinished());

      // 标签位于开关左 / 右半部分的正下方
      this.beginnerText = this.createLabel(root, 'LabelBeginner', 'Beginner', -w / 4);
      this.expertText = this.createLabel(root, 'LabelExpert', 'Expert', w / 4);

      this.root = root;
      this.sw = sw;
    } catch (e) {
      print('[ModeToggle] 错误：创建开关失败：' + String(e));
      this.root = null;
      this.sw = null;
      return;
    }

    this.applyMode(this.mode);
    this.applyVisible();
    print('[ModeToggle] 就绪：当前模式 ' + this.mode);
  }

  private createLabel(parent: SceneObject, name: string, content: string, x: number): Text {
    const obj = global.scene.createSceneObject(name);
    obj.setParent(parent);
    obj.getTransform().setLocalPosition(new vec3(x, LABEL_OFFSET_Y, 0.2));
    const text = obj.createComponent('Component.Text');
    if (!isNull(this.font)) {
      text.font = this.font;
    }
    text.text = content;
    text.size = LABEL_EM_CM * TEXT_SIZE_PER_CM;
    text.layoutRect = Rect.create(-2, 2, -0.6, 0.6);
    text.horizontalAlignment = HorizontalAlignment.Center;
    text.verticalAlignment = VerticalAlignment.Center;
    text.horizontalOverflow = HorizontalOverflow.Overflow;
    text.verticalOverflow = VerticalOverflow.Overflow;
    text.depthTest = true;
    text.twoSided = true;
    text.weight = 700;
    text.outlineSettings.enabled = true;
    text.outlineSettings.size = 0.3;
    text.outlineSettings.fill.color = COLOR_OUTLINE;
    text.setRenderOrder(ORDER_LABEL);
    return text;
  }

  // ---------- 公开接口 ----------

  getMode(): Mode {
    return this.mode;
  }

  /** 程序设置模式并同步开关外观；不触发 onModeChanged */
  setMode(mode: Mode): void {
    if (mode !== 'beginner' && mode !== 'expert') {
      print('[ModeToggle] 错误：无效模式 ' + String(mode) + '，已忽略');
      return;
    }
    this.mode = mode;
    this.applyMode(mode);
  }

  setVisible(visible: boolean): void {
    this.visible = visible === true;
    this.applyVisible();
  }

  isVisible(): boolean {
    return this.visible;
  }

  // ---------- 内部 ----------

  /** 用户操作开关后：与当前模式不同才更新并触发事件 */
  private onSwitchFinished(): void {
    if (this.suppress || this.sw === null) return;
    const next: Mode = this.sw.isOn ? 'expert' : 'beginner';
    if (next === this.mode) return;
    this.mode = next;
    this.updateLabels(next);
    if (this.debugLogChanges) {
      print('[ModeToggle] 用户切换模式：' + next);
    }
    this.modeChangedEvent.invoke(next);
  }

  /** 同步开关位置与标签高亮，期间屏蔽回调 */
  private applyMode(mode: Mode): void {
    this.updateLabels(mode);
    if (this.sw === null) return;
    this.suppress = true;
    try {
      this.sw.isOn = mode === 'expert';
    } finally {
      this.suppress = false;
    }
  }

  private updateLabels(mode: Mode): void {
    if (this.beginnerText !== null) {
      this.beginnerText.textFill.color = mode === 'beginner' ? COLOR_ACTIVE : COLOR_INACTIVE;
    }
    if (this.expertText !== null) {
      this.expertText.textFill.color = mode === 'expert' ? COLOR_ACTIVE : COLOR_INACTIVE;
    }
  }

  private applyVisible(): void {
    if (this.root !== null) {
      this.root.enabled = this.visible;
    }
  }
}
