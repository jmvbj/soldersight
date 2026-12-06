// RealignButton：临时的 "Re-align" 入口（任务 12.3；任务 14.2 的 StepButtons 落地后可替换）
//
// 挂在 BoardRoot 的子节点上（位于板边外侧近端）。运行时创建方块外观、碰撞体、IK Interactable 与文字标签，
// 触发（onTriggerEnd）时调用 InputService.emitRealign()，由 AlignmentController 订阅 onRealign 完成重新对齐。
// 预览里鼠标点击等价于捏合；真机由手部捏合触发同一个 Interactable。
//
// 生命周期：onAwake 只绑定事件；创建组件在 OnStartEvent 之后。所有 catch 均输出日志。

import { Interactable } from 'InteractionKit.lspkg/Components/Interaction/Interactable/Interactable';
import { InputService } from './input/InputService';

const TAG = '[RealignButton]';
const TEXT_SIZE_PER_CM = 43.886;

@component
export class RealignButton extends BaseScriptComponent {
  @input
  @hint('场景中的 InputService：触发时调用 emitRealign()')
  input: InputService;

  @input
  @hint('Assets/Box.mesh：按钮外观')
  boxMesh: RenderMesh;

  @input
  @hint('无光照材质（OverlayMaterial），运行时克隆并上色')
  material: Material;

  @input
  @allowUndefined
  @hint('可选：按钮文字字体')
  font: Font;

  @input
  @hint('按钮尺寸 宽 × 高 × 深（厘米）')
  sizeCm: vec3 = new vec3(3.2, 0.5, 1.2);

  private bound: boolean = false;

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.onStart());
  }

  private onStart(): void {
    if (isNull(this.input) || isNull(this.boxMesh) || isNull(this.material)) {
      print(TAG + ' 错误：input、boxMesh 或 material 未连接，Re-align 按钮不可用');
      return;
    }
    try {
      this.build();
      this.bound = true;
      print(TAG + ' 就绪');
    } catch (e) {
      print(TAG + ' 错误：创建按钮失败：' + String(e));
    }
  }

  private build(): void {
    const obj = this.sceneObject;
    const body = global.scene.createSceneObject('RealignBody');
    body.setParent(obj);
    body.getTransform().setLocalScale(this.sizeCm);
    const visual = body.createComponent('Component.RenderMeshVisual');
    visual.mesh = this.boxMesh;
    const mat = this.material.clone();
    mat.mainPass.baseColor = new vec4(0.1, 0.45, 0.8, 1);
    visual.mainMaterial = mat;

    // 碰撞体与 Interactable 放在父节点上（单位缩放），尺寸为实际厘米
    const collider = obj.createComponent('Physics.ColliderComponent') as ColliderComponent;
    const shape = Shape.createBoxShape();
    shape.size = new vec3(this.sizeCm.x, this.sizeCm.y, this.sizeCm.z);
    collider.shape = shape;
    const it = obj.createComponent(Interactable.getTypeName()) as Interactable;
    it.targetingMode = 3;
    it.onTriggerEnd.add(() => this.onPressed());

    const label = global.scene.createSceneObject('RealignLabel');
    label.setParent(obj);
    label.getTransform().setLocalPosition(new vec3(0, this.sizeCm.y / 2 + 0.05, 0));
    label.getTransform().setLocalRotation(quat.angleAxis(-Math.PI / 2, new vec3(1, 0, 0)));
    const text = label.createComponent('Component.Text');
    if (!isNull(this.font)) text.font = this.font;
    text.text = 'Re-align';
    text.size = 0.6 * TEXT_SIZE_PER_CM;
    text.horizontalAlignment = HorizontalAlignment.Center;
    text.verticalAlignment = VerticalAlignment.Center;
    text.horizontalOverflow = HorizontalOverflow.Overflow;
    text.verticalOverflow = VerticalOverflow.Overflow;
    text.textFill.color = new vec4(1, 1, 1, 1);
    text.setRenderOrder(60);
  }

  private onPressed(): void {
    if (!this.bound) return;
    try {
      print(TAG + ' 点击：重新对齐');
      this.input.emitRealign();
    } catch (e) {
      print(TAG + ' 错误：触发重新对齐失败：' + String(e));
    }
  }
}
