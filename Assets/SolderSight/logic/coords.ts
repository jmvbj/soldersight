// 坐标换算：板面归一化 UV（0~1）与板面毫米坐标之间的转换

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

function assertPositiveSize(name: string, widthMm: number, heightMm: number): void {
  if (!Number.isFinite(widthMm) || widthMm <= 0 || !Number.isFinite(heightMm) || heightMm <= 0) {
    throw new Error(`${name}: 宽高必须为正的有限数值，收到 W=${widthMm}, H=${heightMm}`);
  }
}

/**
 * 将板面 UV 换算为板面毫米坐标（支持非正方形板）：x = u * W，y = v * H。
 * @throws 参数不是有限数值或宽高非正时抛出错误
 */
export function uvToBoardMmXY(
  u: number,
  v: number,
  widthMm: number,
  heightMm: number,
): { x: number; y: number } {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    throw new Error(`uvToBoardMmXY: u、v 必须为有限数值，收到 u=${u}, v=${v}`);
  }
  assertPositiveSize('uvToBoardMmXY', widthMm, heightMm);
  return { x: u * widthMm, y: v * heightMm };
}

/**
 * 将板面毫米坐标换算回 UV：u = x / W，v = y / H。
 * @throws 参数不是有限数值或宽高非正时抛出错误
 */
export function boardMmToUv(
  x: number,
  y: number,
  widthMm: number,
  heightMm: number,
): { u: number; v: number } {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`boardMmToUv: x、y 必须为有限数值，收到 x=${x}, y=${y}`);
  }
  assertPositiveSize('boardMmToUv', widthMm, heightMm);
  return { u: x / widthMm, v: y / heightMm };
}

/** 全部焊盘完成时的文字，例如 "All 24 soldered" */
export function formatCompletion(total: number): string {
  return `All ${total} soldered`;
}
