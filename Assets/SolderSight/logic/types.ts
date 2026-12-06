// 纯逻辑层的数据类型定义（不依赖 Lens Studio），与设计文档保持一致

/** 元件类型 */
export type ComponentType =
  | 'res_0603'
  | 'cap'
  | 'diode_esd'
  | 'ic'
  | 'transistor'
  | 'connector'
  | 'testpoint';

/** 全部合法的元件类型，用于数据校验 */
export const COMPONENT_TYPES: readonly ComponentType[] = [
  'res_0603',
  'cap',
  'diode_esd',
  'ic',
  'transistor',
  'connector',
  'testpoint',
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
export interface Board {
  board: BoardInfo;
  side: 'B.Cu';
  components: Component[];
}

/** 单个元件类型的焊接建议 */
export interface TipEntry {
  temp_c: number;
  tip: TipShape;
  points: string[];
  polarity_note?: string;
}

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
}

/** 停留计时状态 */
export interface Dwell {
  elapsed: number;
}
