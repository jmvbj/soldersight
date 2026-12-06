// ProgressBarView：板子近端边缘的进度条（需求 5.1、5.3）
// 视觉决定以 devpost/design-brief.md 为准：进度条贴在板子边缘，显示 已完成/总数。
//   - 计数口径：按焊盘计数，与 stepController 的 progress(state)（已完成焊盘数 / order 长度）一致；
//     文字为英文 "done / total pads"，进度条填充比例 = done / total；
//   - 使用 UIKit ProgressBar，宽度与板子同宽，平贴略微立起，位于板子近端（+Z 一侧）外侧，不遮挡板面；
//   - 仅新手模式显示：是否显示由任务 7.1 调用 setVisible 控制，本组件不读取任何状态。
//
// 场景要求：
//   BoardRoot/ProgressBar   挂本脚本；位置与朝向在场景里调整（控件朝向本节点的 +Z，运行时子节点挂在其下）
//
// 对外接口：
//   setProgress(done, total)   更新进度条与文字；非法值（NaN、负数）按 0 处理，done 超过 total 时按 total 处理
//   setVisible(v)              显示 / 隐藏整个控件
//   isVisible()                当前是否可见
//
// 调试：debugShow 打开后启动即显示示例进度（默认关，演示完需关回）。
//
// 生命周期：onAwake 只绑定事件；创建组件在 OnStartEvent 之后。

import { ProgressBar } from 'UIKit.lspkg/Scripts/Components/ProgressBar/ProgressBar';
import { getActiveBoard, getBoardDims, countPads, subscribeBoardChanged } from './ActiveBoard';

/** Text.size 与世界空间 em 高度（厘米）的换算：em = size / 43.886 */
const TEXT_SIZE_PER_CM = 43.886;
/** 文字高度（厘米） */
const TEXT_EM_CM = 0.8;
/** 文字渲染顺序，高于进度条本体 */
const ORDER_TEXT = 60;
/** 文字相对进度条中心的垂直距离（厘米，向下为负） */
const TEXT_OFFSET_Y = -1.0;
const COLOR_TEXT = new vec4(1, 1, 1, 1);
const COLOR_OUTLINE = new vec4(0.02, 0.05, 0.08, 1);

@component
export class ProgressBarView extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint('可选：字体资源；留空使用默认字体')
  font: Font;

  @input
  @hint('后备宽度（厘米）：仅当板子数据宽高不可用时使用；正常情况下进度条与板子同宽（取自 Board_Data）')
  barWidthCm: number = 5;

  @input
  @hint('进度条高度（厘米）')
  barHeightCm: number = 0.6;

  @input
  @hint('仅调试：启动即显示示例进度，演示完请关回（默认关）')
  debugShow: boolean = false;

  private root: SceneObject | null = null;
  private bar: ProgressBar | null = null;
  private text: Text | null = null;
  private visible: boolean = true;
  private done: number = 0;
  private total: number = 0;

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
  }

  private onStart(): void {
    try {
      const root = global.scene.createSceneObject('ProgressBarVisual');
      root.setParent(this.getSceneObject());

      // 宽度与板子同宽（取自 Board_Data）；板子数据不可用时才用 barWidthCm 后备值
      let w = this.barWidthCm > 0 ? this.barWidthCm : 5;
      try {
        w = getBoardDims(getActiveBoard()).widthCm;
      } catch (e) {
        print('[ProgressBarView] 警告：读取板子宽度失败，使用后备宽度 ' + w + ' cm：' + String(e));
      }
      const h = this.barHeightCm > 0 ? this.barHeightCm : 0.6;

      const barObj = global.scene.createSceneObject('Bar');
      barObj.setParent(root);
      const bar = barObj.createComponent(ProgressBar.getTypeName()) as ProgressBar;
      bar.size = new vec3(w, h, 0.2);

      const textObj = global.scene.createSceneObject('ProgressText');
      textObj.setParent(root);
      textObj.getTransform().setLocalPosition(new vec3(0, TEXT_OFFSET_Y, 0.2));
      const text = textObj.createComponent('Component.Text');
      if (!isNull(this.font)) {
        text.font = this.font;
      }
      text.size = TEXT_EM_CM * TEXT_SIZE_PER_CM;
      text.layoutRect = Rect.create(-3, 3, -0.6, 0.6);
      text.horizontalAlignment = HorizontalAlignment.Center;
      text.verticalAlignment = VerticalAlignment.Center;
      text.horizontalOverflow = HorizontalOverflow.Overflow;
      text.verticalOverflow = VerticalOverflow.Overflow;
      text.depthTest = true;
      text.twoSided = true;
      text.weight = 700;
      text.textFill.color = COLOR_TEXT;
      text.outlineSettings.enabled = true;
      text.outlineSettings.size = 0.3;
      text.outlineSettings.fill.color = COLOR_OUTLINE;
      text.setRenderOrder(ORDER_TEXT);

      this.root = root;
      this.bar = bar;
      this.text = text;
    } catch (e) {
      print('[ProgressBarView] 错误：创建进度条失败：' + String(e));
      this.root = null;
      this.bar = null;
      this.text = null;
      return;
    }

    // 运行时换板：进度条宽度跟随新板子宽度
    subscribeBoardChanged(() => this.resizeToBoard());
    this.refresh();
    this.applyVisible();
    print('[ProgressBarView] 就绪');
    if (this.debugShow) {
      print('[ProgressBarView] 调试开关已开启，显示示例进度（演示完请关回）');
      const totalPads = countPads(getActiveBoard());
      this.setProgress(Math.floor(totalPads / 4), totalPads);
    }
  }

  // ---------- 公开接口 ----------

  /** 更新进度；按焊盘计数，done 为已完成焊盘数，total 为焊盘总数 */
  setProgress(done: number, total: number): void {
    const t = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
    let d = Number.isFinite(done) && done > 0 ? Math.floor(done) : 0;
    if (d > t) d = t;
    this.done = d;
    this.total = t;
    this.refresh();
  }

  setVisible(visible: boolean): void {
    this.visible = visible === true;
    this.applyVisible();
  }

  isVisible(): boolean {
    return this.visible;
  }

  /** 只读：当前进度（供 LEAF 场景断言） */
  getProgress(): { done: number; total: number } {
    return { done: this.done, total: this.total };
  }

  // ---------- 内部 ----------

  /** 换板后按新板子宽度重设进度条尺寸；失败只记日志，保持原宽度 */
  private resizeToBoard(): void {
    if (this.bar === null) return;
    try {
      const w = getBoardDims(getActiveBoard()).widthCm;
      const h = this.barHeightCm > 0 ? this.barHeightCm : 0.6;
      this.bar.size = new vec3(w, h, 0.2);
      this.refresh();
    } catch (e) {
      print('[ProgressBarView] 警告：换板后重设进度条宽度失败，保持原宽度：' + String(e));
    }
  }

  private refresh(): void {
    if (this.bar !== null) {
      const ratio = this.total > 0 ? this.done / this.total : 0;
      this.bar.updateValue(ratio, true);
    }
    if (this.text !== null) {
      this.text.text = this.done + ' / ' + this.total + ' pads';
    }
  }

  private applyVisible(): void {
    if (this.root !== null) {
      this.root.enabled = this.visible;
    }
  }
}
