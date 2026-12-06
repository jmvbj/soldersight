// CompletionBanner：全部焊完后的完成提示（需求 5.7）
// 视觉决定以 devpost/design-brief.md 为准：全部焊完后板上虚拟元件消失，并出现一个简短的"完成"提示。
//   - 文字为英文 "All N soldered"（N 为元件总数），便于视频评委阅读；
//   - 位置在板子远端（贴图上方）外侧、板面上方，与扫描按钮同一位置（扫描完成后按钮已隐藏），
//     向用户方向微倾，不遮挡板面，不在视野中央或边角；
//   - 浅色（亮薄荷绿）+ 深色描边，高对比度；出现时淡入并从 0.6 倍放大到 1 倍，约 0.5 秒；
//   - 启动时隐藏。
//
// 场景要求：
//   BoardRoot/CompletionBanner   挂本脚本；位置与朝向在场景里调整（文字朝向本节点的 +Z）
//
// 对外接口：
//   show(total)   显示 "All {total} soldered" 并播放出现动画；重复调用只刷新文字，不重播已显示的动画
//   hide()        立即隐藏
//   isShown()     当前是否处于显示（含动画中）状态
//   （任务 7.1 的 MainController 在 isAllDone 时调用 show，本脚本不订阅任何其它模块）
//
// 调试：勾选 debugShow 后启动即显示（默认关闭，演示完需关回）。
//
// 生命周期：onAwake 只绑定事件；创建节点与组件在 OnStartEvent 之后。

import { formatCompletion } from '../logic/coords';
import { getActiveBoard } from './ActiveBoard';

/** Text.size 与世界空间 em 高度（厘米）的换算：em = size / 43.886 */
const TEXT_SIZE_PER_CM = 43.886;
/** 文字高度（厘米），约 1 cm，文字总宽约 7~8 cm */
const TEXT_EM_CM = 1.0;
/** 文字渲染顺序，高于叠加层文字（40）与扫描线（50） */
const ORDER_BANNER = 60;
/** 出现动画：时长（秒）与起始缩放 */
const APPEAR_S = 0.5;
const START_SCALE = 0.6;
/** 颜色：亮薄荷绿，与叠加层完成闪绿同色系；描边为深蓝黑 */
const COLOR_TEXT = new vec3(0.75, 1.0, 0.85);
const COLOR_OUTLINE = new vec3(0.02, 0.05, 0.08);

@component
export class CompletionBanner extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint('可选：字体资源；留空使用默认字体')
  font: Font;

  @input
  @hint('仅调试：启动即显示提示，演示完请关回（默认关）')
  debugShow: boolean = false;

  private textObj: SceneObject | null = null;
  private text: Text | null = null;
  private shown: boolean = false;
  /** 出现动画已播放的时间（秒）；>= APPEAR_S 表示播放完毕 */
  private elapsed: number = APPEAR_S;
  private updateEvent: UpdateEvent | null = null;

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
  }

  private onStart(): void {
    try {
      const obj = global.scene.createSceneObject('CompletionBannerText');
      obj.setParent(this.getSceneObject());
      const text = obj.createComponent('Component.Text');
      if (!isNull(this.font)) {
        text.font = this.font;
      }
      text.size = TEXT_EM_CM * TEXT_SIZE_PER_CM;
      text.layoutRect = Rect.create(-6, 6, -1, 1);
      text.horizontalAlignment = HorizontalAlignment.Center;
      text.verticalAlignment = VerticalAlignment.Center;
      text.horizontalOverflow = HorizontalOverflow.Overflow;
      text.verticalOverflow = VerticalOverflow.Overflow;
      text.depthTest = true;
      text.twoSided = true;
      text.weight = 700;
      text.outlineSettings.enabled = true;
      text.outlineSettings.size = 0.35;
      text.setRenderOrder(ORDER_BANNER);
      obj.enabled = false;
      this.textObj = obj;
      this.text = text;
      this.updateEvent = this.createEvent('UpdateEvent');
      this.updateEvent.bind(() => this.onUpdate());
      this.updateEvent.enabled = false;
    } catch (e) {
      print('[CompletionBanner] 错误：创建提示文字失败：' + String(e));
      this.textObj = null;
      this.text = null;
      return;
    }

    print('[CompletionBanner] 就绪：提示已隐藏');
    if (this.debugShow) {
      print('[CompletionBanner] 调试开关已开启，显示提示（演示完请关回）');
      // 元件总数取自当前板子的 Board_Data
      this.show(getActiveBoard().components.length);
    }
  }

  // ---------- 公开接口 ----------

  /** 显示 "All {total} soldered" 并播放出现动画 */
  show(total: number): void {
    if (this.text === null || this.textObj === null) {
      print('[CompletionBanner] 错误：提示尚未就绪，忽略 show 调用');
      return;
    }
    const n = Number.isFinite(total) && total >= 0 ? Math.floor(total) : 0;
    this.text.text = n > 0 ? formatCompletion(n) : 'All soldered';
    if (this.shown) {
      return;
    }
    this.shown = true;
    this.elapsed = 0;
    this.applyAnimation(0);
    this.textObj.enabled = true;
    if (this.updateEvent !== null) this.updateEvent.enabled = true;
  }

  /** 立即隐藏 */
  hide(): void {
    this.shown = false;
    this.elapsed = APPEAR_S;
    if (this.updateEvent !== null) this.updateEvent.enabled = false;
    if (this.textObj !== null) this.textObj.enabled = false;
  }

  isShown(): boolean {
    return this.shown;
  }

  // ---------- 内部 ----------

  private onUpdate(): void {
    if (!this.shown) return;
    this.elapsed += Math.min(0.1, getDeltaTime());
    const t = Math.min(1, this.elapsed / APPEAR_S);
    this.applyAnimation(t);
    if (t >= 1 && this.updateEvent !== null) {
      this.updateEvent.enabled = false;
    }
  }

  /** t 为 0~1 的动画进度：缓出的放大 + 淡入 */
  private applyAnimation(t: number): void {
    if (this.text === null || this.textObj === null) return;
    const ease = 1 - Math.pow(1 - t, 3);
    const s = START_SCALE + (1 - START_SCALE) * ease;
    this.textObj.getTransform().setLocalScale(new vec3(s, s, s));
    this.text.textFill.color = new vec4(COLOR_TEXT.x, COLOR_TEXT.y, COLOR_TEXT.z, ease);
    this.text.outlineSettings.fill.color = new vec4(COLOR_OUTLINE.x, COLOR_OUTLINE.y, COLOR_OUTLINE.z, ease);
  }
}
