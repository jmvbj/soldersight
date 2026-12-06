// 对齐几何：由两个对角捏合点与桌面法线求板面位姿（纯逻辑，不依赖 Lens API）
// 约定：长度单位为厘米；板面局部坐标 x 向右（u 增大）、y 为法线（朝上）、z 朝向观察者（v 增大）

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 一次捏合命中：命中点与桌面法线（单位：厘米） */
export interface PinchHit {
  point: Vec3;
  normal: Vec3;
}

export interface AlignmentPose {
  /** 板子中心，世界坐标（两次命中点的中点） */
  center: Vec3;
  /** 板面 u 增大方向（单位向量） */
  xAxis: Vec3;
  /** 板面 v 增大方向（单位向量） */
  zAxis: Vec3;
  /** 桌面法线，即板面朝上方向（单位向量） */
  normal: Vec3;
  /** 缩放校验比值 r = 实际对角距离 / 理论对角距离 */
  ratio: number;
}

export type AlignFailure =
  | 'invalid_input'
  | 'points_too_close'
  | 'not_same_plane'
  | 'too_small'
  | 'too_large';

export type AlignResult =
  | { ok: true; pose: AlignmentPose }
  | { ok: false; reason: AlignFailure; ratio?: number };

export const CM_PER_MM = 0.1;
export const SCALE_MIN = 0.9;
export const SCALE_MAX = 1.1;
export const MIN_SPAN_CM = 1.0;
export const MAX_NORMAL_ANGLE_DEG = 15;
export const MAX_HEIGHT_DIFF_CM = 1.0;

// ---------- 向量工具 ----------

export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, k: number): Vec3 => vec3(a.x * k, a.y * k, a.z * k);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));

export function isFiniteVec(a: Vec3 | null | undefined): boolean {
  return (
    !!a &&
    Number.isFinite(a.x) &&
    Number.isFinite(a.y) &&
    Number.isFinite(a.z)
  );
}

/** 归一化；零向量或非有限向量返回 null */
export function normalize(a: Vec3): Vec3 | null {
  if (!isFiniteVec(a)) return null;
  const len = length(a);
  if (!(len > 1e-12) || !Number.isFinite(len)) return null;
  return scale(a, 1 / len);
}

function fail(reason: AlignFailure, ratio?: number): AlignResult {
  return ratio === undefined ? { ok: false, reason } : { ok: false, reason, ratio };
}

/**
 * 由两个对角捏合点计算板面位姿。任何非法输入都返回 ok:false，不抛出异常。
 * 判定顺序：invalid_input → not_same_plane → points_too_close → too_small / too_large。
 * @param p1 第一个角点（观看方向下的左上角）
 * @param p2 对角点
 * @param widthMm 板宽（毫米）
 * @param heightMm 板高（毫米）
 */
export function poseFromCorners(
  p1: PinchHit,
  p2: PinchHit,
  widthMm: number,
  heightMm: number,
): AlignResult {
  if (
    !p1 || !p2 ||
    !isFiniteVec(p1.point) || !isFiniteVec(p2.point) ||
    !isFiniteVec(p1.normal) || !isFiniteVec(p2.normal) ||
    !Number.isFinite(widthMm) || widthMm <= 0 ||
    !Number.isFinite(heightMm) || heightMm <= 0
  ) {
    return fail('invalid_input');
  }
  const n1 = normalize(p1.normal);
  const n2 = normalize(p2.normal);
  if (!n1 || !n2) return fail('invalid_input');

  // 两次命中法线夹角
  const cosAngle = Math.max(-1, Math.min(1, dot(n1, n2)));
  const angleDeg = (Math.acos(cosAngle) * 180) / Math.PI;
  if (angleDeg > MAX_NORMAL_ANGLE_DEG) return fail('not_same_plane');

  const n = normalize(add(n1, n2));
  if (!n) return fail('not_same_plane');

  // 沿法线的高度差
  const d = sub(p2.point, p1.point);
  if (Math.abs(dot(d, n)) > MAX_HEIGHT_DIFF_CM) return fail('not_same_plane');

  // 投影到桌面
  const dPlane = sub(d, scale(n, dot(d, n)));
  const span = length(dPlane);
  if (!Number.isFinite(span) || span < MIN_SPAN_CM) return fail('points_too_close');

  const diagCm = Math.sqrt(widthMm * widthMm + heightMm * heightMm) * CM_PER_MM;
  const ratio = span / diagCm;
  if (ratio < SCALE_MIN) return fail('too_small', ratio);
  if (ratio > SCALE_MAX) return fail('too_large', ratio);

  const dHat = scale(dPlane, 1 / span);
  const phi = Math.atan2(heightMm, widthMm);
  const xAxis = normalize(
    sub(scale(dHat, Math.cos(phi)), scale(cross(dHat, n), Math.sin(phi))),
  );
  if (!xAxis) return fail('invalid_input');
  const zAxis = normalize(cross(xAxis, n));
  if (!zAxis) return fail('invalid_input');

  // 中心取两命中点中点（位于两点平均高度的平面上）
  const center = scale(add(p1.point, p2.point), 0.5);
  return { ok: true, pose: { center, xAxis, zAxis, normal: n, ratio } };
}

/**
 * 把板面 UV 换算为世界坐标（厘米）。
 * uvToWorld = center + (u-0.5)*W*0.1*xAxis + (v-0.5)*H*0.1*zAxis
 * @throws 参数非有限或宽高非正时抛出错误
 */
export function uvToWorld(
  pose: AlignmentPose,
  u: number,
  v: number,
  widthMm: number,
  heightMm: number,
): Vec3 {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    throw new Error(`uvToWorld: u、v 必须为有限数值，收到 u=${u}, v=${v}`);
  }
  if (!Number.isFinite(widthMm) || widthMm <= 0 || !Number.isFinite(heightMm) || heightMm <= 0) {
    throw new Error(`uvToWorld: 宽高必须为正的有限数值，收到 W=${widthMm}, H=${heightMm}`);
  }
  const du = (u - 0.5) * widthMm * CM_PER_MM;
  const dv = (v - 0.5) * heightMm * CM_PER_MM;
  return add(add(pose.center, scale(pose.xAxis, du)), scale(pose.zAxis, dv));
}
