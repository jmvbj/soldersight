// StepController：焊接步骤状态机（纯函数、不可变更新，不依赖 Lens Studio）

import { Board, Mode, PadRef, StepState } from './types';

/** 生成焊盘集合使用的 key */
export function padKey(p: PadRef): string {
  return `${p.ref}:${p.padId}`;
}

/** 位号自然排序：按"字母前缀 + 数字"比较，使 C5 排在 C12 之前；其余情况回退为字符串比较 */
function compareRef(a: string, b: string): number {
  const ma = /^(\D*)(\d+)(.*)$/.exec(a);
  const mb = /^(\D*)(\d+)(.*)$/.exec(b);
  if (ma && mb) {
    if (ma[1] !== mb[1]) return ma[1] < mb[1] ? -1 : 1;
    const na = Number(ma[2]);
    const nb = Number(mb[2]);
    if (na !== nb) return na - nb;
    if (ma[3] !== mb[3]) return ma[3] < mb[3] ? -1 : 1;
    return 0;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 在 order 中查找焊盘下标，不存在返回 -1 */
function indexInOrder(s: StepState, p: PadRef): number {
  return s.order.findIndex((x) => x.ref === p.ref && x.padId === p.padId);
}

/** order 中第一个未完成焊盘，全部完成返回 null */
function firstPending(order: PadRef[], done: Set<string>): PadRef | null {
  return order.find((p) => !done.has(padKey(p))) ?? null;
}

/**
 * 创建初始状态：默认新手模式，order 按 group、再按 ref 稳定排序，
 * 同一元件内保持 board.json 中的焊盘顺序；current 为第一个焊盘。
 */
export function createState(board: Board): StepState {
  const comps = board.components
    .map((c, idx) => ({ c, idx }))
    .sort(
      (a, b) =>
        a.c.group - b.c.group ||
        compareRef(a.c.ref, b.c.ref) ||
        a.idx - b.idx,
    );

  const order: PadRef[] = [];
  const groupOf: Record<string, number> = {};
  for (const { c } of comps) {
    for (const pad of c.pads) {
      const p: PadRef = { ref: c.ref, padId: pad.id };
      order.push(p);
      groupOf[padKey(p)] = c.group;
    }
  }

  return {
    mode: 'beginner',
    order,
    groupOf,
    done: new Set<string>(),
    current: order.length > 0 ? order[0] : null,
  };
}

/** 切换模式，保留 done 与 current */
export function setMode(s: StepState, m: Mode): StepState {
  return { ...s, mode: m, done: new Set(s.done) };
}

/**
 * 标记焊盘完成并推进：current 变为 order 中第一个未完成焊盘，全部完成则为 null。
 * 不在 order 中的焊盘视为无效输入，返回原状态。
 */
export function completePad(s: StepState, p: PadRef): StepState {
  if (indexInOrder(s, p) < 0) return s;
  const done = new Set(s.done);
  const alreadyDone = done.has(padKey(p));
  done.add(padKey(p));
  const next: StepState = { ...s, done, current: firstPending(s.order, done) };
  // 已完成的焊盘重复完成时不重复记录，保证 history 与 done 一致
  if (!alreadyDone) {
    next.history = [...(s.history ?? []), { ref: p.ref, padId: p.padId }];
  }
  return next;
}

/**
 * 撤销最近一次完成：history 为空或缺失时原样返回；
 * 否则弹出最后一项，从 done 删除，并把 current 设为该焊盘（两种模式相同）。
 */
export function undoLast(s: StepState): StepState {
  const h = s.history;
  if (!h || h.length === 0) return s;
  const last = h[h.length - 1];
  const done = new Set(s.done);
  done.delete(padKey(last));
  return { ...s, done, current: { ref: last.ref, padId: last.padId }, history: h.slice(0, -1) };
}

/** 完成当前焊盘并推进，等价于对 current 调用 completePad；current 为 null 时原样返回 */
export function nextPad(s: StepState): StepState {
  if (s.current === null) return s;
  return completePad(s, s.current);
}

/**
 * 点选目标：仅老手模式有效；新手模式或焊盘不在 order 中时返回原状态。
 */
export function selectTarget(s: StepState, p: PadRef): StepState {
  if (s.mode !== 'expert') return s;
  const idx = indexInOrder(s, p);
  if (idx < 0) return s;
  return { ...s, done: new Set(s.done), current: s.order[idx] };
}

/** 完成比例 done / total，范围 0~1；order 为空时返回 0 */
export function progress(s: StepState): number {
  const total = s.order.length;
  if (total === 0) return 0;
  const doneCount = s.order.reduce((n, p) => n + (s.done.has(padKey(p)) ? 1 : 0), 0);
  return doneCount / total;
}

/**
 * 当前可见焊盘：
 * - 老手模式：全部焊盘；
 * - 新手模式：当前目标所在分组中未完成的焊盘与当前焊盘（无当前目标时为空）。
 */
export function visiblePads(s: StepState): PadRef[] {
  if (s.mode === 'expert') return [...s.order];
  const cur = s.current;
  if (cur === null) return [];
  const group = s.groupOf[padKey(cur)];
  return s.order.filter((p) => {
    const k = padKey(p);
    const isCurrent = p.ref === cur.ref && p.padId === cur.padId;
    return isCurrent || (s.groupOf[k] === group && !s.done.has(k));
  });
}

/** 是否全部焊盘已完成（order 为空视为未完成，避免空数据误报完成） */
export function isAllDone(s: StepState): boolean {
  return s.order.length > 0 && s.order.every((p) => s.done.has(padKey(p)));
}
