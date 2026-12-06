// StepButtons：Next / Back / Re-align / Clear progress 四个大按钮（v2 需求 11.1、11.2、11.4、11.7、12.4；任务 14.1）
//
// 运行时创建（与 RealignButton 同一做法：Box 网格外观 + 碰撞体 + IK Interactable + 文字），不依赖预制体。
// 布局与朝向（按 specs-interaction-recipes / LEAF solder-ik-reach 的教训）：
//   - 按钮正面竖直（不倾斜），只绕竖直轴转向用户（每帧偏航对准相机），避免倾斜面导致 IK 手捏不到；
//   - 碰撞体就是按钮外形：默认 4.5 × 3 × 1.2 cm（宽 × 高 × 厚），大于需求要求的 3 × 2 cm；
//   - 相邻按钮中心距 = 宽度 × 1.5 以上（默认 7 cm），避免命中区重叠（技能「Space adjacent tappable controls apart」）；
//   - 位于板边之外：四个按钮在板子近端边缘外侧排成一排（Re-align、Back、Next、Clear progress），
//     不再前后两排（任务 14.2 截图确认竖直按钮前后排列时近排会挡住远排）。
//     坐标均为本节点局部坐标；本节点应挂在 BoardRoot 下（原点为板中心、单位厘米、+Z 指向近端 / 贴图下方）。
//
// 事件：Next / Back / Re-align 触发时调用 InputService.emitNext / emitBack / emitRealign（订阅方只需订阅 InputService）；
//   Clear progress 通过本组件的 onClearProgress 发出（InputService 无对应事件）。
// 可用性：setNextEnabled(false) 把 Next 显示为灰色并忽略点击（需求 11.4）；setBackEnabled 同理；
//   setStepButtonsVisible(false) 隐藏 Next / Back（扫描完成前）；Re-align / Clear 的显示由 enableRealign / enableClear 控制。
//
// 生命周期：onAwake 只绑定事件；创建组件在 OnStartEvent 之后。所有 catch 均输出日志。

import { Interactable } from 'InteractionKit.lspkg/Components/Interaction/Interactable/Interactable';
import WorldCameraFinderProvider from 'InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider';
import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { InputService } from './input/InputService';
import { getActiveBoard, getBoardDims, subscribeBoardChanged } from './ActiveBoard';

const TAG = '[StepButtons]';
const TEXT_SIZE_PER_CM = 43.886;

/** 需求 11.7：可捏合区域不小于 3 厘米 × 2 厘米 */
const MIN_W_CM = 3;
const MIN_H_CM = 2;
const DEFAULT_W_CM = 4.5;
const DEFAULT_H_CM = 3;
const DEPTH_CM = 1.2;

type ButtonId = 'next' | 'back' | 'realign' | 'clear';

interface ButtonVis {
  id: ButtonId;
  root: SceneObject;
  body: RenderMeshVisual;
  material: Material;
  text: Text;
  enabled: boolean;
  baseColor: vec4;
}

const COLOR_NEXT = new vec4(0.15, 0.75, 0.35, 1);
const COLOR_BACK = new vec4(0.95, 0.65, 0.15, 1);
const COLOR_REALIGN = new vec4(0.1, 0.45, 0.8, 1);
const COLOR_CLEAR = new vec4(0.8, 0.25, 0.25, 1);
const COLOR_DISABLED = new vec4(0.35, 0.35, 0.35, 1);

@component
export class StepButtons extends BaseScriptComponent {
  @input
  @hint('场景中的 InputService：Next / Back / Re-align 触发时调用其 emit 方法')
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
  @hint('按钮宽度（厘米），不小于 3；非法值回退 4.5')
  widthCm: number = DEFAULT_W_CM;

  @input
  @hint('按钮高度（厘米），不小于 2；非法值回退 3')
  heightCm: number = DEFAULT_H_CM;

  @input
  @hint('相邻按钮中心距（厘米），不小于宽度的 1.5 倍；非法值回退为宽度 × 1.5')
  spacingCm: number = 7;

  @input
  @hint('板边外侧间距（厘米）：第一排按钮的前沿到板近端边缘的距离')
  edgeGapCm: number = 2;

  @input
  @hint('是否创建 Re-align 按钮（若场景里仍保留临时的 RealignButton，请关闭其中一个）')
  enableRealign: boolean = true;

  @input
  @hint('是否创建 Clear progress 按钮')
  enableClear: boolean = true;

  private readonly clearEvent: Event<void> = new Event<void>();
  /** Clear progress 被捏合；订阅者负责清除存档并重置状态 */
  readonly onClearProgress: PublicApi<void> = this.clearEvent.publicApi();

  private buttons: ButtonVis[] = [];
  private stepVisible: boolean = false;
  private ready: boolean = false;
  private w: number = DEFAULT_W_CM;
  private h: number = DEFAULT_H_CM;

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('LateUpdateEvent').bind(() => this.faceUser());
  }

  private onStart(): void {
    if (isNull(this.boxMesh) || isNull(this.material)) {
      print(TAG + ' 错误：boxMesh 或 material 未连接，按钮不可用');
      return;
    }
    if (isNull(this.input)) {
      print(TAG + ' 警告：input 未连接，Next / Back / Re-align 点击不会产生事件');
    }
    try {
      this.build();
      this.ready = true;
      this.applyVisibility();
      // 运行时换板：按钮排布在板子近端边缘外，随板高移动
      subscribeBoardChanged(() => this.relayout());
      print(TAG + ' 就绪：' + this.buttons.map((b) => b.id).join('、') + '，按钮 ' + this.w + ' × ' + this.h + ' cm');
    } catch (e) {
      print(TAG + ' 错误：创建按钮失败：' + String(e));
    }
  }

  // ---------- 公开接口 ----------

  /** Next 可用性：不可用时显示灰色并忽略点击（全部完成时由 MainController 置 false） */
  setNextEnabled(on: boolean): void {
    this.setEnabled('next', on);
  }

  /** Back 可用性：无可撤销记录时置 false 显示灰色 */
  setBackEnabled(on: boolean): void {
    this.setEnabled('back', on);
  }

  /** 显示或隐藏 Next / Back（扫描完成前隐藏）；Re-align / Clear 不受影响 */
  setStepButtonsVisible(visible: boolean): void {
    this.stepVisible = visible === true;
    this.applyVisibility();
  }

  /** 只读：按钮当前是否可用，未创建的按钮返回 null（供 LEAF 断言） */
  isButtonEnabled(id: ButtonId): boolean | null {
    const b = this.find(id);
    return b === null ? null : b.enabled;
  }

  // ---------- 构建 ----------

  private build(): void {
    this.w = this.widthCm >= MIN_W_CM && isFinite(this.widthCm) ? this.widthCm : DEFAULT_W_CM;
    this.h = this.heightCm >= MIN_H_CM && isFinite(this.heightCm) ? this.heightCm : DEFAULT_H_CM;
    if (this.w !== this.widthCm || this.h !== this.heightCm) {
      print(TAG + ' 警告：按钮尺寸 ' + this.widthCm + ' × ' + this.heightCm + ' 低于 3 × 2 cm 或非法，已回退为 ' + this.w + ' × ' + this.h);
    }
    const minSpacing = this.w * 1.5;
    const spacing = isFinite(this.spacingCm) && this.spacingCm >= minSpacing ? this.spacingCm : minSpacing;

    const dims = getBoardDims(getActiveBoard());
    // 局部坐标：+Z 指向近端；按钮中心高度 = 半个按钮高 + 0.3 cm，使底边离开板面平面
    const y = this.h / 2 + 0.3;
    const z = dims.heightCm / 2 + this.edgeGapCm + DEPTH_CM / 2;

    // 单排布局（任务 14.2 调整）：竖直按钮前后两排时，用户俯视下近排会完全挡住远排，
    // 因此四个按钮放在同一排：Re-align、Back、Next、Clear progress，Back / Next 居中
    if (this.enableRealign) {
      this.addButton('realign', 'Re-align', COLOR_REALIGN, -spacing * 1.5, y, z, () => this.fire('realign'));
    }
    this.addButton('back', 'Back', COLOR_BACK, -spacing / 2, y, z, () => this.fire('back'));
    this.addButton('next', 'Next', COLOR_NEXT, spacing / 2, y, z, () => this.fire('next'));
    if (this.enableClear) {
      this.addButton('clear', 'Clear progress', COLOR_CLEAR, spacing * 1.5, y, z, () => this.fire('clear'));
    }
  }

  /** 换板后按新板高重设按钮的 z（x、y 不变）；失败只记日志 */
  private relayout(): void {
    try {
      const dims = getBoardDims(getActiveBoard());
      const z = dims.heightCm / 2 + this.edgeGapCm + DEPTH_CM / 2;
      for (const b of this.buttons) {
        const t = b.root.getTransform();
        const p = t.getLocalPosition();
        t.setLocalPosition(new vec3(p.x, p.y, z));
      }
    } catch (e) {
      print(TAG + ' 错误：换板后重排按钮失败：' + String(e));
    }
  }

  private addButton(id: ButtonId, label: string, color: vec4, x: number, y: number, z: number, onPress: () => void): void {
    const root = global.scene.createSceneObject('StepButton_' + id);
    root.setParent(this.sceneObject);
    root.getTransform().setLocalPosition(new vec3(x, y, z));

    // 外观：子节点缩放为实际尺寸
    const body = global.scene.createSceneObject('Body');
    body.setParent(root);
    body.getTransform().setLocalScale(new vec3(this.w, this.h, DEPTH_CM));
    const visual = body.createComponent('Component.RenderMeshVisual') as RenderMeshVisual;
    visual.mesh = this.boxMesh;
    const mat = this.material.clone();
    mat.mainPass.baseColor = color;
    visual.mainMaterial = mat;

    // 碰撞体与 Interactable 放在父节点（单位缩放），尺寸为实际厘米，覆盖整个按钮外形
    const collider = root.createComponent('Physics.ColliderComponent') as ColliderComponent;
    const shape = Shape.createBoxShape();
    shape.size = new vec3(this.w, this.h, DEPTH_CM);
    collider.shape = shape;
    const it = root.createComponent(Interactable.getTypeName()) as Interactable;
    it.targetingMode = 3;
    it.onTriggerEnd.add(() => onPress());

    // 文字放在正面（+Z 面）前方
    const label3d = global.scene.createSceneObject('Label');
    label3d.setParent(root);
    label3d.getTransform().setLocalPosition(new vec3(0, 0, DEPTH_CM / 2 + 0.05));
    const text = label3d.createComponent('Component.Text') as Text;
    if (!isNull(this.font)) text.font = this.font;
    text.text = label;
    text.size = (this.h * 0.3) * TEXT_SIZE_PER_CM;
    text.horizontalAlignment = HorizontalAlignment.Center;
    text.verticalAlignment = VerticalAlignment.Center;
    text.horizontalOverflow = HorizontalOverflow.Overflow;
    text.verticalOverflow = VerticalOverflow.Overflow;
    text.textFill.color = new vec4(1, 1, 1, 1);
    text.setRenderOrder(60);

    this.buttons.push({ id, root, body: visual, material: mat, text, enabled: true, baseColor: color });
  }

  // ---------- 行为 ----------

  private find(id: ButtonId): ButtonVis | null {
    for (const b of this.buttons) if (b.id === id) return b;
    return null;
  }

  private setEnabled(id: ButtonId, on: boolean): void {
    const b = this.find(id);
    if (b === null) return;
    b.enabled = on === true;
    b.material.mainPass.baseColor = b.enabled ? b.baseColor : COLOR_DISABLED;
  }

  private applyVisibility(): void {
    if (!this.ready) return;
    for (const b of this.buttons) {
      const stepBtn = b.id === 'next' || b.id === 'back';
      b.root.enabled = stepBtn ? this.stepVisible : true;
    }
  }

  private fire(id: ButtonId): void {
    const b = this.find(id);
    if (b === null || !b.enabled || !b.root.enabled) return;
    try {
      print(TAG + ' 点击：' + id);
      switch (id) {
        case 'next':
          if (!isNull(this.input)) this.input.emitNext();
          break;
        case 'back':
          if (!isNull(this.input)) this.input.emitBack();
          break;
        case 'realign':
          if (!isNull(this.input)) this.input.emitRealign();
          break;
        case 'clear':
          this.clearEvent.invoke();
          break;
      }
    } catch (e) {
      print(TAG + ' 错误：处理按钮 ' + id + ' 点击失败：' + String(e));
    }
  }

  /** 每帧让按钮正面（+Z）绕竖直轴转向用户，保持竖直不倾斜 */
  private faceUser(): void {
    if (!this.ready) return;
    try {
      const cam = WorldCameraFinderProvider.getInstance().getTransform().getWorldPosition();
      for (const b of this.buttons) {
        if (!b.root.enabled) continue;
        const t = b.root.getTransform();
        const p = t.getWorldPosition();
        const flat = new vec3(cam.x - p.x, 0, cam.z - p.z);
        if (flat.length > 0.001) {
          t.setWorldRotation(quat.lookAt(flat.normalize(), vec3.up()));
        }
      }
    } catch (e) {
      print(TAG + ' 错误：更新按钮朝向失败：' + String(e));
    }
  }
}
