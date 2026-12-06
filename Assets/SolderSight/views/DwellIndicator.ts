// DwellIndicator：目标焊盘上的环形停留进度（需求 6.1、6.2，视觉以 devpost/design-brief.md 为准）
//   - 在目标焊盘周围画一圈由小方片拼成的圆环，进度 0~1 按顺时针（贴图视角，从正上方起）逐段点亮；
//   - 未点亮的部分显示为淡色底环，进度为 0 时整体隐藏；
//   - 颜色用品红（1.0, 0.35, 0.95），与叠加层的黄（待焊）、青（当前目标）、绿（完成）区分清楚；
//   - 输入：目标焊盘的板面坐标（UV 或毫米，原点在贴图左上角）与进度 0~1。
//
// 场景要求：本脚本挂在 BoardRoot 的子节点（DwellIndicator）上；BoardRoot 不缩放、原点为板子中心、
// 单位厘米，+X 指向贴图右侧，+Z 指向贴图下方，+Y 为板面法线，因此环直接用板面局部坐标摆放。
//
// 对外接口：
//   setTargetUv(u, v) / setTargetMm(xMm, yMm)   设置目标焊盘位置
//   setProgress(p)                              设置进度 0~1（非有限值按 0 处理），0 时隐藏
//   hide()                                      等价于 setProgress(0)
//   getProgress()                               当前进度
//
// 生命周期：onAwake 只绑定事件；创建节点与读取输入放在 OnStartEvent 之后。

import { getActiveBoard, getBoardDims } from './ActiveBoard';

/** 圆环分段数 */
const SEGMENTS = 36;
/** 环相对板面的抬高（厘米），高于叠加层文字（0.1） */
const RING_LIFT = 0.16;
/** 渲染顺序：高于叠加层文字（40）与扫描线（50） */
const RING_ORDER = 60;
/** 品红：与叠加层黄 / 青 / 绿都不同 */
const COLOR_RING = new vec3(1.0, 0.35, 0.95);
const ALPHA_ON = 0.95;
const ALPHA_BG = 0.28;

@component
export class DwellIndicator extends BaseScriptComponent {
  @input
  @hint('Assets/Plane.mesh：1×1 厘米平面网格，用于圆环分段')
  planeMesh: RenderMesh;

  @input
  @hint('OverlayMaterial：无光照、Normal 混合的材质，运行时克隆')
  ringMaterial: Material;

  @input
  @hint('圆环半径（厘米，中心线），默认 0.32 即约 6.4 毫米直径')
  ringRadiusCm: number = 0.32;

  @input
  @hint('圆环线宽（厘米）')
  ringThicknessCm: number = 0.1;

  @input
  @hint('仅调试：开启后进度自动循环 0→1，演示圆环外观；默认关闭')
  debugDemo: boolean = false;

  private root: SceneObject | null = null;
  private segments: { obj: SceneObject; visual: RenderMeshVisual; lit: boolean }[] = [];
  private matOn: Material | null = null;
  private matBg: Material | null = null;
  private progress: number = 0;
  private ready: boolean = false;
  private targetXcm: number = 0;
  private targetZcm: number = 0;
  private demoT: number = 0;

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => this.onUpdate());
  }

  private onStart(): void {
    if (isNull(this.planeMesh) || isNull(this.ringMaterial)) {
      print('[DwellIndicator] 错误：planeMesh 或 ringMaterial 未连接，停留圆环不可用');
      return;
    }
    try {
      this.build();
      this.ready = true;
      this.apply();
      print('[DwellIndicator] 就绪：圆环 ' + SEGMENTS + ' 段，初始隐藏');
    } catch (e) {
      print('[DwellIndicator] 错误：创建圆环失败：' + String(e));
      this.ready = false;
    }
  }

  private build(): void {
    const radius = this.ringRadiusCm > 0 ? this.ringRadiusCm : 0.32;
    const thick = this.ringThicknessCm > 0 ? this.ringThicknessCm : 0.1;
    this.matOn = this.ringMaterial.clone();
    this.matOn.mainPass.baseColor = new vec4(COLOR_RING.x, COLOR_RING.y, COLOR_RING.z, ALPHA_ON);
    this.matBg = this.ringMaterial.clone();
    this.matBg.mainPass.baseColor = new vec4(COLOR_RING.x, COLOR_RING.y, COLOR_RING.z, ALPHA_BG);

    const root = global.scene.createSceneObject('DwellRing');
    root.setParent(this.sceneObject);
    root.enabled = false;
    this.root = root;

    // 每段弦长略大于相邻段间距，避免出现缝隙
    const segLen = ((2 * Math.PI * radius) / SEGMENTS) * 1.18;
    for (let i = 0; i < SEGMENTS; i++) {
      // 从正上方（贴图上方，-Z）起顺时针
      const phi = ((i + 0.5) / SEGMENTS) * 2 * Math.PI;
      const obj = global.scene.createSceneObject('Seg' + i);
      obj.setParent(root);
      const t = obj.getTransform();
      t.setLocalPosition(new vec3(radius * Math.sin(phi), 0, -radius * Math.cos(phi)));
      t.setLocalRotation(quat.angleAxis(-phi, vec3.up()));
      t.setLocalScale(new vec3(segLen, 1, thick));
      const visual = obj.createComponent('Component.RenderMeshVisual') as RenderMeshVisual;
      visual.mesh = this.planeMesh;
      visual.mainMaterial = this.matBg;
      visual.setRenderOrder(RING_ORDER);
      this.segments.push({ obj, visual, lit: false });
    }
  }

  // ---------- 公开接口 ----------

  /** 目标焊盘位置（板面 UV，原点在贴图左上角） */
  setTargetUv(u: number, v: number): void {
    if (!isFinite(u + v)) {
      print('[DwellIndicator] 警告：目标 UV 非有限数值，已忽略');
      return;
    }
    try {
      const d = getBoardDims(getActiveBoard());
      this.targetXcm = (u - 0.5) * d.widthCm;
      this.targetZcm = (v - 0.5) * d.heightCm;
    } catch (e) {
      print('[DwellIndicator] 错误：读取板子宽高失败，目标位置未更新：' + String(e));
      return;
    }
    this.apply();
  }

  /** 目标焊盘位置（板面毫米坐标，原点在贴图左上角；u = x / 宽，v = y / 高） */
  setTargetMm(xMm: number, yMm: number): void {
    try {
      const d = getBoardDims(getActiveBoard());
      this.setTargetUv(xMm / d.widthMm, yMm / d.heightMm);
    } catch (e) {
      print('[DwellIndicator] 错误：读取板子宽高失败，目标位置未更新：' + String(e));
    }
  }

  /** 设置进度 0~1；非有限值按 0 处理，0 时整体隐藏 */
  setProgress(p: number): void {
    const v = isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
    if (v === this.progress) return;
    this.progress = v;
    this.apply();
  }

  hide(): void {
    this.setProgress(0);
  }

  getProgress(): number {
    return this.progress;
  }

  // ---------- 内部 ----------

  private onUpdate(): void {
    if (!this.debugDemo || !this.ready) return;
    // 仅调试：2 秒一圈
    this.demoT = (this.demoT + Math.min(0.1, getDeltaTime())) % 2.4;
    this.setProgress(Math.min(1, this.demoT / 2.0));
  }

  private apply(): void {
    if (!this.ready || this.root === null) return;
    const show = this.progress > 0;
    if (this.root.enabled !== show) this.root.enabled = show;
    if (!show) return;
    this.root.getTransform().setLocalPosition(new vec3(this.targetXcm, RING_LIFT, this.targetZcm));
    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      const lit = (i + 0.5) / SEGMENTS <= this.progress + 1e-6;
      if (lit !== s.lit) {
        s.lit = lit;
        s.visual.mainMaterial = lit ? (this.matOn as Material) : (this.matBg as Material);
      }
    }
  }
}
