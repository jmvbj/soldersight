// Board_Id：由 Board_Data 规范化内容计算的 FNV-1a 32 位哈希（8 位小写十六进制）
// 规范与 tools/parse_pcb.py、浏览器端 parser.js 保持一致。
// 不依赖 Lens Studio，也不依赖 TextEncoder / crypto。

import { Board, Component, Pad } from './types';

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** 位号自然排序键：前缀、数字、完整位号（数字相同时用完整位号保证全序） */
function compareRef(a: string, b: string): number {
  const ka = refKey(a);
  const kb = refKey(b);
  if (ka.prefix !== kb.prefix) return ka.prefix < kb.prefix ? -1 : 1;
  if (ka.num !== kb.num) return ka.num - kb.num;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function refKey(ref: string): { prefix: string; num: number } {
  let prefix = '';
  let num = '';
  for (const c of ref) {
    if (c >= '0' && c <= '9') num += c;
    else if (num === '') prefix += c;
  }
  return { prefix, num: num === '' ? 0 : parseInt(num, 10) };
}

/** 焊盘编号按字符串（UTF-16 码元序）排序 */
function comparePadId(a: Pad, b: Pad): number {
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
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
  return `${p.id}@${p.u.toFixed(3)},${p.v.toFixed(3)}`;
}

function componentPart(c: Component): string {
  const pads = [...c.pads].sort(comparePadId).map(padPart).join(';');
  return `${c.ref}:${pads}`;
}

/**
 * 规范化字符串：
 * side|W(2位)|H(2位)|各元件（按位号自然序，用 | 连接）
 * 元件：ref:id@u,v;id@u,v（焊盘按编号排序，u、v 保留 3 位小数）
 */
export function canonicalBoardString(board: Board): string {
  const comps = [...board.components]
    .sort((a, b) => compareRef(a.ref, b.ref))
    .map(componentPart);
  return [
    board.side,
    board.board.width_mm.toFixed(2),
    board.board.height_mm.toFixed(2),
    ...comps,
  ].join('|');
}

/** 计算 Board_Id（8 位小写十六进制） */
export function computeBoardId(board: Board): string {
  return fnv1a32Hex(canonicalBoardString(board));
}
