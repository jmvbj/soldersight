// ProgressStore：按 board_id 保存/恢复焊接进度与对齐记录（纯逻辑，不依赖 Lens Studio）
// 持久化由视图层（ProgressService）提供 KeyValueStore 适配；本文件只做序列化与状态映射。
// 注意：Lens Studio 的 TS 配置不收窄布尔判别联合，本文件不使用此类联合类型。

import { AlignmentPose, Vec3 } from './alignment';
import { Board, Mode, PadRef, StepState } from './types';

/** 键值存储接口（Lens 层用 GeneralDataStore / PersistentStorageSystem 适配，测试用内存实现） */
export interface KeyValueStore {
  getString(key: string): string | null;
  putString(key: string, value: string): void;
  remove(key: string): void;
}

/** 进度记录：done 为焊盘键 `ref:padId` 的数组（无重复） */
export interface ProgressRecord {
  boardId: string;
  done: string[];
  mode: Mode;
  savedAt: number;
}

/** 对齐记录（预览器与 AnchorService 共用） */
export interface AlignmentRecord {
  boardId: string;
  pose: AlignmentPose;
  anchorId?: string;
  savedAt: number;
}

export const progressKey = (boardId: string): string => `soldersight.progress.${boardId}`;
export const alignmentKey = (boardId: string): string => `soldersight.alignment.${boardId}`;

// ---------- 通用校验工具 ----------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && isFinite(v);
}

function safeJsonParse(text: string | null): unknown {
  if (typeof text !== 'string' || text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    // 非法 JSON 视为无记录，由调用方从空进度开始
    log('[progressStore] 记录无法解析，已忽略');
    return null;
  }
}

function parseVec3(v: unknown): Vec3 | null {
  if (!isPlainObject(v)) return null;
  const x = v.x;
  const y = v.y;
  const z = v.z;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) return null;
  return { x, y, z };
}

/** 日志输出，与 repository.ts 一致使用 console.error（Lens 与 Jest 均可用） */
function log(msg: string): void {
  console.error(msg);
}

// ---------- 进度记录 ----------

/** 序列化为 JSON 字符串 */
export function serializeProgress(r: ProgressRecord): string {
  return JSON.stringify({
    boardId: r.boardId,
    done: r.done,
    mode: r.mode,
    savedAt: r.savedAt,
  });
}

/** 解析进度记录；任何非法输入返回 null，不抛出 */
export function parseProgress(text: string | null): ProgressRecord | null {
  const o = safeJsonParse(text);
  if (!isPlainObject(o)) return null;
  const boardId = o.boardId;
  const done = o.done;
  const mode = o.mode;
  const savedAt = o.savedAt;
  if (typeof boardId !== 'string' || boardId.length === 0) return null;
  if (!Array.isArray(done)) return null;
  if (mode !== 'beginner' && mode !== 'expert') return null;
  if (!isFiniteNumber(savedAt)) return null;
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const k of done) {
    if (typeof k !== 'string') return null;
    if (!seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  return { boardId, done: keys, mode, savedAt };
}

/** 由步骤状态生成记录（done 按 order 顺序输出，保证结果稳定） */
export function recordFromState(boardId: string, s: StepState, now: number): ProgressRecord {
  const done: string[] = [];
  const seen = new Set<string>();
  for (const p of s.order) {
    const k = `${p.ref}:${p.padId}`;
    if (s.done.has(k) && !seen.has(k)) {
      seen.add(k);
      done.push(k);
    }
  }
  return { boardId, done, mode: s.mode, savedAt: now };
}

/**
 * 把记录恢复到新建状态上：
 * - record 为 null，或 board 声明了 board_id 且与记录不一致，原样返回 fresh；
 * - 只保留同时出现在 record.done 与 fresh.order 中的焊盘键；
 * - current 为 order 中第一个未完成焊盘；history 按 order 重建；mode 取记录值。
 */
export function applyRecord(board: Board, fresh: StepState, r: ProgressRecord | null): StepState {
  if (r === null) return fresh;
  if (typeof board.board_id === 'string' && board.board_id !== r.boardId) return fresh;
  const wanted = new Set<string>(r.done);
  const done = new Set<string>();
  const history: PadRef[] = [];
  let current: PadRef | null = null;
  for (const p of fresh.order) {
    const k = `${p.ref}:${p.padId}`;
    if (wanted.has(k)) {
      done.add(k);
      history.push({ ref: p.ref, padId: p.padId });
    } else if (current === null) {
      current = p;
    }
  }
  return { ...fresh, mode: r.mode, done, current, history };
}

export function saveProgress(store: KeyValueStore, r: ProgressRecord): void {
  store.putString(progressKey(r.boardId), serializeProgress(r));
}

/** 读取并解析；存储读取异常或记录非法均返回 null；记录内 boardId 与键不一致也视为非法 */
export function loadProgress(store: KeyValueStore, boardId: string): ProgressRecord | null {
  let text: string | null = null;
  try {
    text = store.getString(progressKey(boardId));
  } catch (e) {
    log('[progressStore] 读取存储失败，从空进度开始');
    return null;
  }
  const r = parseProgress(text);
  if (r === null || r.boardId !== boardId) return null;
  return r;
}

/** 只删除本板记录 */
export function clearProgress(store: KeyValueStore, boardId: string): void {
  store.remove(progressKey(boardId));
}

// ---------- 对齐记录 ----------

export function serializeAlignment(r: AlignmentRecord): string {
  const out: Record<string, unknown> = {
    boardId: r.boardId,
    pose: {
      center: r.pose.center,
      xAxis: r.pose.xAxis,
      zAxis: r.pose.zAxis,
      normal: r.pose.normal,
      ratio: r.pose.ratio,
    },
    savedAt: r.savedAt,
  };
  if (typeof r.anchorId === 'string') out.anchorId = r.anchorId;
  return JSON.stringify(out);
}

/** 解析对齐记录；非法返回 null，不抛出 */
export function parseAlignment(text: string | null): AlignmentRecord | null {
  const o = safeJsonParse(text);
  if (!isPlainObject(o)) return null;
  const boardId = o.boardId;
  const savedAt = o.savedAt;
  const poseRaw = o.pose;
  if (typeof boardId !== 'string' || boardId.length === 0) return null;
  if (!isFiniteNumber(savedAt)) return null;
  if (!isPlainObject(poseRaw)) return null;
  const center = parseVec3(poseRaw.center);
  const xAxis = parseVec3(poseRaw.xAxis);
  const zAxis = parseVec3(poseRaw.zAxis);
  const normal = parseVec3(poseRaw.normal);
  const ratio = poseRaw.ratio;
  if (center === null || xAxis === null || zAxis === null || normal === null) return null;
  if (!isFiniteNumber(ratio)) return null;
  const rec: AlignmentRecord = {
    boardId,
    pose: { center, xAxis, zAxis, normal, ratio },
    savedAt,
  };
  if (o.anchorId !== undefined) {
    if (typeof o.anchorId !== 'string') return null;
    rec.anchorId = o.anchorId;
  }
  return rec;
}

export function saveAlignment(store: KeyValueStore, r: AlignmentRecord): void {
  store.putString(alignmentKey(r.boardId), serializeAlignment(r));
}

export function loadAlignment(store: KeyValueStore, boardId: string): AlignmentRecord | null {
  let text: string | null = null;
  try {
    text = store.getString(alignmentKey(boardId));
  } catch (e) {
    log('[progressStore] 读取对齐记录失败');
    return null;
  }
  const r = parseAlignment(text);
  if (r === null || r.boardId !== boardId) return null;
  return r;
}

export function clearAlignment(store: KeyValueStore, boardId: string): void {
  store.remove(alignmentKey(boardId));
}

