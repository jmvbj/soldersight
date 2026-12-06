// 纯逻辑层的数据类型定义（不依赖 Lens Studio），与设计文档保持一致

/** 元件类型 */
export type ComponentType =
  | 'res_0603'
  | 'cap'
  | 'diode_esd'
  | 'ic'
  | 'transistor'
  | 'connector'
  | 'testpoint'
  | 'res_0402'
  | 'res_0805'
  | 'res_1206'
  | 'cap_1206'
  | 'cap_electrolytic'
  | 'sot23_5'
  | 'ic_soic'
  | 'ic_qfn'
  | 'through_hole'
  | 'other';

/** 全部合法的元件类型，用于数据校验 */
export const COMPONENT_TYPES: readonly ComponentType[] = [
  'res_0603',
  'cap',
  'diode_esd',
  'ic',
  'transistor',
  'connector',
  'testpoint',
  'res_0402',
  'res_0805',
  'res_1206',
  'cap_1206',
  'cap_electrolytic',
  'sot23_5',
  'ic_soic',
  'ic_qfn',
  'through_hole',
  'other',
];

/** 烙铁头类型 */
export type TipShape = '尖头' | '刀头' | '马蹄头';

/** 全部合法的烙铁头取值 */
export const TIP_SHAPES: readonly TipShape[] = ['尖头', '刀头', '马蹄头'];

/** 板面归一化坐标（0~1） */
export interface UV {
  u: number;
  v: number;
}

/** 焊盘 */
export interface Pad {
  id: string;
  u: number;
  v: number;
  w_mm: number;
  h_mm: number;
}

/** 极性信息，仅有极性的元件才有 */
export interface Polarity {
  pin1: UV;
  direction: string;
}

/** 元件 */
export interface Component {
  ref: string;
  value: string;
  footprint: string;
  type: ComponentType;
  group: number;
  center: UV;
  rotation: number;
  polarity?: Polarity;
  pads: Pad[];
}

/** 板框信息 */
export interface BoardInfo {
  width_mm: number;
  height_mm: number;
  x_min: number;
  x_max: number;
  y_min: number;
  y_max: number;
}

/** board.json 的整体结构 */
/** 被指导焊接的板面 */
export type BoardSide = 'F.Cu' | 'B.Cu';

export interface Board {
  /** 第一版数据缺失该字段 */
  schema_version?: number;
  /** 第一版数据缺失该字段，可由 computeBoardId 现算 */
  board_id?: string;
  /** 第一版数据缺失该字段，缺失时 Repository 不校验元件数 */
  component_count?: number;
  board: BoardInfo;
  side: BoardSide;
  components: Component[];
}

/** 单个元件类型的焊接建议 */
export interface TipEntry {
  temp_c: number;
  tip: TipShape;
  points: string[];
  polarity_note?: string;
  /** 英文要点（v2 新增，可选；缺失时回退中文 points） */
  points_en?: string[];
  /** 英文极性说明（v2 新增，可选；缺失时回退中文 polarity_note） */
  polarity_note_en?: string;
}

/** 提示卡显示语言 */
export type Language = 'en' | 'zh';

/** tips.json 的整体结构 */
export type Tips = Partial<Record<ComponentType, TipEntry>>;

/** 焊盘状态 */
export type PadState = 'pending' | 'current' | 'done';

/** 使用模式 */
export type Mode = 'beginner' | 'expert';

/** 焊盘引用：元件位号 + 焊盘编号 */
export interface PadRef {
  ref: string;
  padId: string;
}

/** 步骤状态（所有更新均为不可变） */
export interface StepState {
  mode: Mode;
  /** 按 group、再按 ref 稳定排序的焊盘顺序 */
  order: PadRef[];
  /** 焊盘所属分组，key = `${ref}:${padId}`，供新手模式判定"当前分组" */
  groupOf: Record<string, number>;
  /** 已完成焊盘集合，key = `${ref}:${padId}` */
  done: Set<string>;
  current: PadRef | null;
  /** 第二版新增：按完成先后记录经 completePad 完成的焊盘，供 undoLast 撤销；缺失视为空 */
  history?: PadRef[];
}

/** 停留计时状态 */
export interface Dwell {
  elapsed: number;
}
