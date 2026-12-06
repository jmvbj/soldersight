// VirtualTable：虚拟桌面与 Board_Model（板面尺寸取自 Board_Data 的 width_mm / height_mm）
// 对应需求 3.1、3.2、3.4、3.5、3.10，v2 需求 5.5。
// 场景结构（由场景中手工搭建，本脚本只做坐标换算、校验与板面平面缩放）：
//   VirtualTable（挂本脚本，位于起始视角前方约 40 cm、略低于视线）
//     ├─ Desktop     桌面（仅作为视觉参照）
//     └─ BoardRoot   不缩放的板面根节点，原点为板子中心，单位厘米；
//          └─ BoardModel  1×1 厘米 Plane 网格的板面平面，贴 Board_Texture；
//                         运行时由本脚本按板子宽高把 X、Z 缩放设为 (宽mm/10, 高mm/10)，Y 缩放保持不变
//   后续 Overlay 应挂在 BoardRoot 下，随板子移动和旋转。
// 板面局部约定：BoardRoot 的 +X 指向贴图右侧（宽度方向），+Z 指向贴图下方（图像 v 增大方向，高度方向），+Y 为板面法线（朝上）。

import { getActiveBoard, getBoardDims, BoardDims, subscribeBoardChanged } from './ActiveBoard';
import { boardData as defaultBoardData } from '../data/board_data';

/** 板面平面节点名（BoardRoot 的子孙节点） */
const BOARD_MODEL_NAME = 'BoardModel';

@component
export class VirtualTable extends BaseScriptComponent {
  @input
  @hint("不缩放的板面根节点（原点为板子中心）")
  boardRoot: SceneObject;

  @input
  @allowUndefined
  @hint('可选：非默认板（没有贴图的 demo-small 与云端板）使用的无贴图材质，运行时克隆并设为 plainColor；留空则换板时板面材质不变')
  plainMaterial: Material;

  @input
  @hint('无贴图板的板面颜色（中性灰）')
  plainColor: vec4 = new vec4(0.55, 0.55, 0.55, 1);

  /** 板面平面原有的贴图材质（首次换材质前记录） */
  private texturedMaterial: Material | null = null;
  /** plainMaterial 的运行时克隆（只创建一次） */
  private plainClone: Material | null = null;

  /** 校验 @input 已连接，未连接时输出错误日志 */
  private checkInputs(): boolean {
    if (isNull(this.boardRoot)) {
      print("[VirtualTable] 错误：boardRoot 未连接");
      return false;
    }
    return true;
  }

  onAwake(): void {
    this.checkInputs();
    this.createEvent('OnStartEvent').bind(() => {
      this.applyBoardScale();
      this.applyBoardMaterial();
      // 运行时换板：按新板子宽高重设板面平面缩放，并按是否有贴图切换材质
      subscribeBoardChanged(() => {
        this.applyBoardScale();
        this.applyBoardMaterial();
      });
    });
  }

  /**
   * 按当前板子切换板面材质：默认板（board_id 与 board_data.ts 相同，有贴图）用场景原有材质，
   * 其它板（demo-small、云端板，没有贴图）用 plainMaterial 的克隆并设为 plainColor（中性灰）。
   * plainMaterial 未连接时不改动材质。
   */
  private applyBoardMaterial(): void {
    if (!this.checkInputs() || isNull(this.plainMaterial)) return;
    try {
      const model = this.findBoardModel(this.boardRoot);
      if (model === null) return;
      const visual = model.getComponent('Component.RenderMeshVisual') as RenderMeshVisual;
      if (isNull(visual)) {
        print('[VirtualTable] 警告：BoardModel 上没有 RenderMeshVisual，板面材质未切换');
        return;
      }
      if (this.texturedMaterial === null) this.texturedMaterial = visual.mainMaterial;
      const textured = getActiveBoard().board_id === defaultBoardData.board_id;
      if (textured) {
        visual.mainMaterial = this.texturedMaterial;
      } else {
        if (this.plainClone === null) {
          this.plainClone = this.plainMaterial.clone();
          this.plainClone.mainPass.baseColor = this.plainColor;
        }
        visual.mainMaterial = this.plainClone;
      }
      print('[VirtualTable] 板面材质：' + (textured ? '贴图' : '纯灰（无贴图）'));
    } catch (e) {
      print('[VirtualTable] 错误：切换板面材质失败：' + String(e));
    }
  }

  /** 当前板子尺寸；板子数据宽高非法时输出日志并返回 null */
  getBoardDims(): BoardDims | null {
    try {
      return getBoardDims(getActiveBoard());
    } catch (e) {
      print('[VirtualTable] 错误：读取板子宽高失败：' + String(e));
      return null;
    }
  }

  /** 板面毫米尺寸 {widthMm, heightMm}；不可用时返回 null */
  getBoardSizeMm(): { widthMm: number; heightMm: number } | null {
    const d = this.getBoardDims();
    return d === null ? null : { widthMm: d.widthMm, heightMm: d.heightMm };
  }

  /** 板面根节点的 Transform；未连接时返回 null */
  getBoardTransform(): Transform | null {
    if (!this.checkInputs()) {
      return null;
    }
    return this.boardRoot.getTransform();
  }

  /** 在 BoardRoot 下按名称查找板面平面（深度优先） */
  private findBoardModel(node: SceneObject): SceneObject | null {
    for (let i = 0; i < node.getChildrenCount(); i++) {
      const child = node.getChild(i);
      if (child.name === BOARD_MODEL_NAME) return child;
      const deeper = this.findBoardModel(child);
      if (deeper !== null) return deeper;
    }
    return null;
  }

  /** 按板子宽高设置板面平面缩放：X = 宽(cm)，Z = 高(cm)，Y 保持场景值 */
  applyBoardScale(): void {
    if (!this.checkInputs()) return;
    const d = this.getBoardDims();
    if (d === null) return;
    const model = this.findBoardModel(this.boardRoot);
    if (model === null) {
      print('[VirtualTable] 警告：BoardRoot 下找不到 ' + BOARD_MODEL_NAME + '，板面平面未缩放');
      return;
    }
    const t = model.getTransform();
    const s = t.getLocalScale();
    t.setLocalScale(new vec3(d.widthCm, s.y, d.heightCm));
    print(
      '[VirtualTable] 板面 ' + d.widthMm + ' × ' + d.heightMm + ' mm，平面缩放 (' +
        d.widthCm + ', ' + s.y + ', ' + d.heightCm + ')',
    );
  }

  /**
   * 世界坐标 → 板面 UV（原点在贴图左上角，u 向右、v 向下，范围 0~1）。
   * 与 logic/coords.ts 中 boardMmToUv 的定义一致（u = x / 宽，v = y / 高）。
   * 结果带 inside 标志：点在板面矩形之外时为 false（UV 仍给出，可能超出 0~1）。
   * 输入含非有限数值、节点未连接或板子宽高非法时返回 null。
   */
  worldToBoardUv(world: vec3): { u: number; v: number; height: number; inside: boolean } | null {
    const t = this.getBoardTransform();
    const d = this.getBoardDims();
    if (t === null || d === null || !world || !isFinite(world.x + world.y + world.z)) {
      return null;
    }
    const local = t.getInvertedWorldTransform().multiplyPoint(world);
    const u = local.x / d.widthCm + 0.5;
    const v = local.z / d.heightCm + 0.5;
    const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
    // height：到板面的垂直距离（厘米），烙铁尖在板上方为正
    return { u, v, height: local.y, inside };
  }

  /** 世界坐标 → 板面毫米坐标（原点在贴图左上角，x 向右、y 向下） */
  worldToBoardMm(world: vec3): { x: number; y: number; height: number; inside: boolean } | null {
    const r = this.worldToBoardUv(world);
    const d = this.getBoardDims();
    if (r === null || d === null) {
      return null;
    }
    return { x: r.u * d.widthMm, y: r.v * d.heightMm, height: r.height * 10, inside: r.inside };
  }

  /** 板面 UV → 世界坐标（板面上，法线方向偏移 offsetCm 厘米） */
  boardUvToWorld(u: number, v: number, offsetCm: number = 0): vec3 | null {
    const t = this.getBoardTransform();
    const d = this.getBoardDims();
    if (t === null || d === null || !isFinite(u + v + offsetCm)) {
      return null;
    }
    const local = new vec3((u - 0.5) * d.widthCm, offsetCm, (v - 0.5) * d.heightCm);
    return t.getWorldTransform().multiplyPoint(local);
  }

  /** 板面毫米坐标 → 世界坐标 */
  boardMmToWorld(xMm: number, yMm: number, offsetCm: number = 0): vec3 | null {
    const d = this.getBoardDims();
    if (d === null) {
      return null;
    }
    return this.boardUvToWorld(xMm / d.widthMm, yMm / d.heightMm, offsetCm);
  }
}
