// 坐标换算：板面归一化 UV（0~1）与 50 mm 板面平面坐标之间的转换

/**
 * 将板面 UV 换算为板面平面上的毫米坐标。
 * 原点在图左上角，x 向右、y 向下，与 v 向下的定义一致。
 * @param u 水平归一化坐标，0 为图左
 * @param v 垂直归一化坐标，0 为图上
 * @param sizeMm 板面边长（毫米）
 * @throws 参数不是有限数值或 sizeMm 非正时抛出错误
 */
export function uvToBoardMm(
  u: number,
  v: number,
  sizeMm: number,
): { x: number; y: number } {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    throw new Error(`uvToBoardMm: u、v 必须为有限数值，收到 u=${u}, v=${v}`);
  }
  if (!Number.isFinite(sizeMm) || sizeMm <= 0) {
    throw new Error(`uvToBoardMm: sizeMm 必须为正的有限数值，收到 ${sizeMm}`);
  }
  return { x: u * sizeMm, y: v * sizeMm };
}
