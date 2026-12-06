// VirtualTable：虚拟桌面与 Board_Model（50×50 mm 板面）
// 对应需求 3.1、3.2、3.4、3.5、3.10。
// 场景结构（由场景中手工搭建，本脚本只做坐标换算与校验）：
//   VirtualTable（挂本脚本，位于起始视角前方约 40 cm、略低于视线）
//     ├─ Desktop     桌面（仅作为视觉参照）
//     └─ BoardRoot   不缩放的板面根节点，原点为板子中心，单位厘米；
//          └─ BoardModel  50×50 mm 平面，贴 Board_Texture
//   后续 Overlay 应挂在 BoardRoot 下，随板子移动和旋转。
// 板面局部约定：BoardRoot 的 +X 指向贴图右侧，+Z 指向贴图下方（图像 v 增大方向），+Y 为板面法线（朝上）。

/** 板子边长（毫米） */
export const BOARD_SIZE_MM = 50;
/** 板子边长（厘米，世界单位） */
export const BOARD_SIZE_CM = BOARD_SIZE_MM / 10;

@component
export class VirtualTable extends BaseScriptComponent {
  @input
  @hint("不缩放的板面根节点（原点为板子中心）")
  boardRoot: SceneObject;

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
  }

  /** 板面根节点的 Transform；未连接时返回 null */
  getBoardTransform(): Transform | null {
    if (!this.checkInputs()) {
      return null;
    }
    return this.boardRoot.getTransform();
  }

  /**
   * 世界坐标 → 板面 UV（原点在贴图左上角，u 向右、v 向下，范围 0~1）。
   * 与 logic/coords.ts 中 uvToBoardMm 的定义一致。
   * 结果带 inside 标志：点在板面矩形之外时为 false（UV 仍给出，可能超出 0~1）。
   * 输入含非有限数值或节点未连接时返回 null。
   */
  worldToBoardUv(world: vec3): { u: number; v: number; height: number; inside: boolean } | null {
    const t = this.getBoardTransform();
    if (t === null || !world || !isFinite(world.x + world.y + world.z)) {
      return null;
    }
    const local = t.getInvertedWorldTransform().multiplyPoint(world);
    const u = local.x / BOARD_SIZE_CM + 0.5;
    const v = local.z / BOARD_SIZE_CM + 0.5;
    const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
    // height：到板面的垂直距离（厘米），烙铁尖在板上方为正
    return { u, v, height: local.y, inside };
  }

  /** 世界坐标 → 板面毫米坐标（原点在贴图左上角，x 向右、y 向下） */
  worldToBoardMm(world: vec3): { x: number; y: number; height: number; inside: boolean } | null {
    const r = this.worldToBoardUv(world);
    if (r === null) {
      return null;
    }
    return { x: r.u * BOARD_SIZE_MM, y: r.v * BOARD_SIZE_MM, height: r.height * 10, inside: r.inside };
  }

  /** 板面 UV → 世界坐标（板面上，法线方向偏移 offsetCm 厘米） */
  boardUvToWorld(u: number, v: number, offsetCm: number = 0): vec3 | null {
    const t = this.getBoardTransform();
    if (t === null || !isFinite(u + v + offsetCm)) {
      return null;
    }
    const local = new vec3((u - 0.5) * BOARD_SIZE_CM, offsetCm, (v - 0.5) * BOARD_SIZE_CM);
    return t.getWorldTransform().multiplyPoint(local);
  }

  /** 板面毫米坐标 → 世界坐标 */
  boardMmToWorld(xMm: number, yMm: number, offsetCm: number = 0): vec3 | null {
    return this.boardUvToWorld(xMm / BOARD_SIZE_MM, yMm / BOARD_SIZE_MM, offsetCm);
  }
}
