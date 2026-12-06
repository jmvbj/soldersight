// Board_Id：由 Board_Data 规范化内容计算的 FNV-1a 32 位哈希（8 位小写十六进制）
// 规范与 tools/parse_pcb.py、浏览器端 parser.js 保持一致。
// 不依赖 Lens Studio，也不依赖 TextEncoder / crypto。

import { Board, Component, Pad } from './types';

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** 按 Unicode 码点比较字符串（与 Python 一致，不同于 UTF-16 码元序） */
function cmpStr(a: string, b: string): number {
  if (a === b) return 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ca = a.codePointAt(i) as number;
    const cb = b.codePointAt(j) as number;
    if (ca !== cb) return ca < cb ? -1 : 1;
    i += ca > 0xffff ? 2 : 1;
    j += cb > 0xffff ? 2 : 1;
  }
  if (i < a.length) return 1;
  if (j < b.length) return -1;
  return 0;
}

/** 位号自然排序键：前缀、数字（BigInt，避免超长数字丢精度） */
function refKey(ref: string): { prefix: string; num: bigint } {
  let prefix = '';
  let num = '';
  for (const c of ref) {
    if (c >= '0' && c <= '9') num += c;
    else if (num === '') prefix += c;
  }
  return { prefix, num: num === '' ? BigInt(0) : BigInt(num) };
}

/** 位号排序：前缀、数字、完整位号（与 Python 的 (natural_key, ref) 一致） */
function compareRef(a: string, b: string): number {
  const ka = refKey(a);
  const kb = refKey(b);
  const byPrefix = cmpStr(ka.prefix, kb.prefix);
  if (byPrefix !== 0) return byPrefix;
  if (ka.num !== kb.num) return ka.num < kb.num ? -1 : 1;
  return cmpStr(a, b);
}

/**
 * 与 Python fixed() 一致：按十进制精确值保留 d 位小数，
 * 恰好平局时正数远离 0，负数靠近 0；-0 输出带负号。
 */
function fixed(x: number, d: number): string {
  if (!isFinite(x)) return String(x);
  const neg = x < 0 || (x === 0 && 1 / x < 0);
  const ax = Math.abs(x);
  const full = ax.toFixed(100);
  const cut = full.indexOf('.') + 1 + d;
  const isTie = /^50*$/.test(full.slice(cut));
  const body = neg && isTie ? full.slice(0, cut) : ax.toFixed(d);
  return (neg ? '-' : '') + body;
}
/** 把字符串编码为 UTF-8 字节 */
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return out;
}

/** FNV-1a 32 位哈希，返回 8 位小写十六进制 */
export function fnv1a32Hex(text: string): string {
  let h = FNV_OFFSET >>> 0;
  for (const b of utf8Bytes(text)) {
    h ^= b;
    h = Math.imul(h, FNV_PRIME) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function padPart(p: Pad): string {
  return `${p.id}@${fixed(p.u, 3)},${fixed(p.v, 3)}`;
}

function componentPart(c: Component): string {
  const pads = c.pads.map(padPart).sort(cmpStr).join(';');
  return `${c.ref}:${pads}`;
}

/**
 * 规范化字符串：
 * side|W(2位)|H(2位)|各元件（按位号自然序，用 | 连接）
 * 元件：ref:id@u,v;id@u,v（焊盘按整串 "id@u,v" 的码点序排序，u、v 保留 3 位小数）
 */
export function canonicalBoardString(board: Board): string {
  const comps = [...board.components]
    .sort((a, b) => compareRef(a.ref, b.ref))
    .map(componentPart);
  return [
    board.side,
    fixed(board.board.width_mm, 2),
    fixed(board.board.height_mm, 2),
    ...comps,
  ].join('|');
}

/** 计算 Board_Id（8 位小写十六进制） */
export function computeBoardId(board: Board): string {
  return fnv1a32Hex(canonicalBoardString(board));
}
