// ActiveBoard：视图层共用的"当前板子"与板子尺寸换算（任务 4.2）
// 视图层各脚本不再写死元件数与板边长，统一从当前板子的 Board_Data 读取 width_mm / height_mm。
// 默认板子为 board_data.ts（esp-50）；示例板见 data/sample_boards.ts 的 SAMPLE_BOARDS。
//
// 坐标约定（与 logic/coords.ts 的 uvToBoardMmXY 一致）：x = u * widthMm，y = v * heightMm；
// 板面局部 +X 对应宽度方向，+Z 对应高度方向，单位厘米时除以 10。

import { Board } from '../logic/types';
import { uvToBoardMmXY } from '../logic/coords';
import { boardData } from '../data/board_data';
import { SAMPLE_BOARDS } from '../data/sample_boards';

/**
 * 运行时数据源：默认 'esp-50'。
 * 验证非正方形板时可临时改为 'demo-small'（40×30 mm），验证后必须改回 'esp-50'。
 */
const ACTIVE_BOARD_ID = 'esp-50';

/** 板子尺寸（毫米与厘米） */
export interface BoardDims {
  widthMm: number;
  heightMm: number;
  widthCm: number;
  heightCm: number;
}

let activeBoard: Board | null = null;

/** 取当前板子；首次调用时按 ACTIVE_BOARD_ID 选择，找不到时回退默认板子并输出日志 */
export function getActiveBoard(): Board {
  if (activeBoard !== null) return activeBoard;
  let picked: Board = boardData;
  const found = SAMPLE_BOARDS.find((s) => s.id === ACTIVE_BOARD_ID);
  if (found !== undefined) {
    picked = found.board;
  } else {
    print('[ActiveBoard] 警告：找不到示例板 ' + ACTIVE_BOARD_ID + '，使用默认板子 board_data.ts');
  }
  activeBoard = picked;
  return picked;
}

/** 切换当前板子（后续的板子选择功能使用；调用前各视图应尚未初始化） */
export function setActiveBoard(board: Board): void {
  activeBoard = board;
}

/**
 * 读取板子宽高。宽高不是正的有限数值时抛出错误，调用方负责 try/catch 并输出日志。
 */
export function getBoardDims(board: Board): BoardDims {
  const w = board.board.width_mm;
  const h = board.board.height_mm;
  // 借用 uvToBoardMmXY 的参数校验：宽高非正或非有限时抛出
  uvToBoardMmXY(0, 0, w, h);
  return { widthMm: w, heightMm: h, widthCm: w / 10, heightCm: h / 10 };
}

/** 板面 UV → 毫米坐标（支持非正方形板） */
export function padUvToMm(board: Board, u: number, v: number): { xMm: number; yMm: number } {
  const d = getBoardDims(board);
  const r = uvToBoardMmXY(u, v, d.widthMm, d.heightMm);
  return { xMm: r.x, yMm: r.y };
}

/** 板子全部焊盘数 */
export function countPads(board: Board): number {
  let n = 0;
  for (const c of board.components) n += c.pads.length;
  return n;
}
