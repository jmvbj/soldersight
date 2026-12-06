// 数据加载与校验：BoardRepository / TipsRepository
// 不依赖文件系统与 Lens Studio：由调用方提供 JSON 文本（或已解析对象）与来源名称。
// 加载失败时输出文件名与原因，并抛出 DataLoadError，不静默忽略。

import {
  Board,
  Component,
  COMPONENT_TYPES,
  ComponentType,
  TIP_SHAPES,
  TipEntry,
  Tips,
} from './types';

/** 日志输出函数，默认写入 console.error，测试中可替换 */
export type Logger = (message: string) => void;

const defaultLogger: Logger = (m) => console.error(m);

/** UV 允许的溢出范围（焊盘稍有溢出时告警） */
const UV_TOLERANCE = 0.02;

/** 数据加载或校验失败 */
export class DataLoadError extends Error {
  readonly source: string;
  readonly reason: string;

  constructor(source: string, reason: string) {
    super(`[数据加载失败] ${source}: ${reason}`);
    this.name = 'DataLoadError';
    this.source = source;
    this.reason = reason;
  }
}

/** 校验选项 */
export interface BoardLoadOptions {
  /**
   * 期望的元件数量。
   * 缺省（undefined）时以 Board_Data 的 component_count 为准，该字段缺失（第一版数据）则不校验；
   * 显式传入数值则以其为准；传 null 跳过数量检查。
   */
  expectedComponentCount?: number | null;
  logger?: Logger;
}

export interface TipsLoadOptions {
  logger?: Logger;
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

/** 解析 JSON 文本，失败时抛出带来源的错误 */
function parseJson(source: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new DataLoadError(source, `JSON 解析失败: ${msg}`);
  }
}

/** 递归检查是否含有网络名字段（net / net_name / netname） */
function containsNetField(x: unknown): boolean {
  if (Array.isArray(x)) {
    return x.some(containsNetField);
  }
  if (isObject(x)) {
    return Object.keys(x).some(
      (k) => /^net(_?name)?$/i.test(k) || containsNetField(x[k]),
    );
  }
  return false;
}

/** 统一包装：将校验阶段的错误记入日志后抛出 */
function fail(source: string, reason: string, logger: Logger): never {
  const err = new DataLoadError(source, reason);
  logger(err.message);
  throw err;
}

/**
 * 板子数据仓库。
 * 通过 BoardRepository.fromJson / fromObject 构造，构造失败即抛错。
 */
export class BoardRepository {
  readonly board: Board;
  private readonly byRef: Map<string, Component>;

  private constructor(board: Board) {
    this.board = board;
    this.byRef = new Map(board.components.map((c) => [c.ref, c]));
  }

  /** 从 JSON 文本加载并校验 */
  static fromJson(
    source: string,
    text: string,
    options: BoardLoadOptions = {},
  ): BoardRepository {
    const logger = options.logger ?? defaultLogger;
    let data: unknown;
    try {
      data = parseJson(source, text);
    } catch (e) {
      if (e instanceof DataLoadError) logger(e.message);
      throw e;
    }
    return BoardRepository.fromObject(source, data, options);
  }

  /** 从已解析对象（例如后备模块 board_data.ts）加载并校验 */
  static fromObject(
    source: string,
    data: unknown,
    options: BoardLoadOptions = {},
  ): BoardRepository {
    const logger = options.logger ?? defaultLogger;

    if (!isObject(data)) fail(source, '根节点不是对象', logger);
    if (containsNetField(data)) fail(source, '数据中不应包含网络名字段', logger);
    if (data.side !== 'B.Cu' && data.side !== 'F.Cu') {
      fail(source, `side 必须为 "F.Cu" 或 "B.Cu"，收到 ${JSON.stringify(data.side)}`, logger);
    }

    // 期望元件数：显式选项优先；否则取数据自带的 component_count；都没有则不校验
    let expected: number | null;
    if (options.expectedComponentCount !== undefined) {
      expected = options.expectedComponentCount;
    } else if (data.component_count === undefined) {
      expected = null;
    } else if (
      isFiniteNumber(data.component_count) &&
      Number.isInteger(data.component_count) &&
      data.component_count >= 0
    ) {
      expected = data.component_count;
    } else {
      fail(source, `component_count 不是非负整数: ${JSON.stringify(data.component_count)}`, logger);
    }

    const info = data.board;
    if (!isObject(info)) fail(source, '缺少 board 板框信息', logger);
    for (const k of ['width_mm', 'height_mm', 'x_min', 'x_max', 'y_min', 'y_max']) {
      if (!isFiniteNumber(info[k])) fail(source, `board.${k} 不是有效数值`, logger);
    }

    if (!Array.isArray(data.components)) {
      fail(source, 'components 不是数组', logger);
    }
    const comps = data.components as unknown[];
    if (expected !== null && comps.length !== expected) {
      fail(source, `元件数量应为 ${expected}，实际为 ${comps.length}`, logger);
    }

    const seen = new Set<string>();
    comps.forEach((raw, i) => {
      const where = `components[${i}]`;
      if (!isObject(raw)) fail(source, `${where} 不是对象`, logger);
      if (typeof raw.ref !== 'string' || raw.ref === '') {
        fail(source, `${where}.ref 缺失或为空`, logger);
      }
      const ref = raw.ref;
      if (seen.has(ref)) fail(source, `位号重复: ${ref}`, logger);
      seen.add(ref);

      if (typeof raw.value !== 'string') fail(source, `${ref}.value 不是字符串`, logger);
      if (typeof raw.footprint !== 'string') {
        fail(source, `${ref}.footprint 不是字符串`, logger);
      }
      if (!COMPONENT_TYPES.includes(raw.type as ComponentType)) {
        fail(source, `${ref}.type 非法: ${JSON.stringify(raw.type)}`, logger);
      }
      if (!isFiniteNumber(raw.group)) fail(source, `${ref}.group 不是有效数值`, logger);
      if (!isFiniteNumber(raw.rotation)) {
        fail(source, `${ref}.rotation 不是有效数值`, logger);
      }

      const center = raw.center;
      if (!isObject(center) || !isFiniteNumber(center.u) || !isFiniteNumber(center.v)) {
        fail(source, `${ref}.center 缺失或不是有效 UV`, logger);
      }
      if (raw.polarity !== undefined) {
        const p = raw.polarity;
        if (
          !isObject(p) ||
          !isObject(p.pin1) ||
          !isFiniteNumber(p.pin1.u) ||
          !isFiniteNumber(p.pin1.v) ||
          typeof p.direction !== 'string'
        ) {
          fail(source, `${ref}.polarity 结构非法`, logger);
        }
      }

      if (!Array.isArray(raw.pads) || raw.pads.length === 0) {
        fail(source, `${ref}.pads 缺失或为空`, logger);
      }
      const padIds = new Set<string>();
      (raw.pads as unknown[]).forEach((pad, j) => {
        const pw = `${ref}.pads[${j}]`;
        if (!isObject(pad)) fail(source, `${pw} 不是对象`, logger);
        if (typeof pad.id !== 'string' || pad.id === '') {
          fail(source, `${pw}.id 缺失或为空`, logger);
        }
        if (padIds.has(pad.id)) fail(source, `${ref} 焊盘编号重复: ${pad.id}`, logger);
        padIds.add(pad.id);
        for (const k of ['u', 'v', 'w_mm', 'h_mm']) {
          if (!isFiniteNumber(pad[k])) fail(source, `${pw}.${k} 不是有效数值`, logger);
        }
        const pu = pad.u as number;
        const pv = pad.v as number;
        if (
          pu < -UV_TOLERANCE ||
          pu > 1 + UV_TOLERANCE ||
          pv < -UV_TOLERANCE ||
          pv > 1 + UV_TOLERANCE
        ) {
          fail(source, `${pw} 超出板面范围: u=${pu}, v=${pv}`, logger);
        }
        if (pu < 0 || pu > 1 || pv < 0 || pv > 1) {
          logger(`[告警] ${source}: ${pw} 轻微溢出板面: u=${pu}, v=${pv}`);
        }
      });
    });

    return new BoardRepository(data as unknown as Board);
  }

  /** 全部元件 */
  getComponents(): Component[] {
    return this.board.components;
  }

  /** 按位号查找元件，不存在返回 undefined */
  getComponent(ref: string): Component | undefined {
    return this.byRef.get(ref);
  }
}

/**
 * 焊接建议仓库。
 * 缺少某类型条目不视为加载失败（由 TipResolver 降级处理）；
 * 但已存在的条目必须结构合法。
 */
export class TipsRepository {
  readonly tips: Tips;

  private constructor(tips: Tips) {
    this.tips = tips;
  }

  /** 从 JSON 文本加载并校验 */
  static fromJson(
    source: string,
    text: string,
    options: TipsLoadOptions = {},
  ): TipsRepository {
    const logger = options.logger ?? defaultLogger;
    let data: unknown;
    try {
      data = parseJson(source, text);
    } catch (e) {
      if (e instanceof DataLoadError) logger(e.message);
      throw e;
    }
    return TipsRepository.fromObject(source, data, options);
  }

  /** 从已解析对象（例如后备模块 tips_data.ts）加载并校验 */
  static fromObject(
    source: string,
    data: unknown,
    options: TipsLoadOptions = {},
  ): TipsRepository {
    const logger = options.logger ?? defaultLogger;
    if (!isObject(data)) fail(source, '根节点不是对象', logger);

    for (const [key, raw] of Object.entries(data)) {
      // 以下划线开头的键视为说明字段（如占位声明），跳过
      if (key.startsWith('_')) continue;
      if (!COMPONENT_TYPES.includes(key as ComponentType)) {
        fail(source, `未知的元件类型键: ${key}`, logger);
      }
      if (!isObject(raw)) fail(source, `${key} 条目不是对象`, logger);
      if (!isFiniteNumber(raw.temp_c)) fail(source, `${key}.temp_c 不是有效数值`, logger);
      if (!TIP_SHAPES.includes(raw.tip as TipEntry['tip'])) {
        fail(source, `${key}.tip 非法: ${JSON.stringify(raw.tip)}`, logger);
      }
      if (
        !Array.isArray(raw.points) ||
        raw.points.length === 0 ||
        !raw.points.every((p) => typeof p === 'string' && p !== '')
      ) {
        fail(source, `${key}.points 必须为非空字符串数组`, logger);
      }
      if (raw.polarity_note !== undefined && typeof raw.polarity_note !== 'string') {
        fail(source, `${key}.polarity_note 不是字符串`, logger);
      }
    }

    const tips: Tips = {};
    for (const t of COMPONENT_TYPES) {
      if (data[t] !== undefined) tips[t] = data[t] as TipEntry;
    }
    return new TipsRepository(tips);
  }

  /** 按类型获取条目，缺失返回 undefined */
  getEntry(type: ComponentType): TipEntry | undefined {
    return this.tips[type];
  }
}
