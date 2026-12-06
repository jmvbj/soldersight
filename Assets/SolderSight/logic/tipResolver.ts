// TipResolver：根据元件与 Tips_Data 生成提示卡内容（纯逻辑，不依赖 Lens Studio）
// 所有焊接建议内容均来自 Tips_Data，此处只负责拼装，不硬编码建议。

import { Component, ComponentType, Tips } from './types';

/** 提示卡解析结果 */
export interface ResolvedTip {
  /** 提示卡逐行文本 */
  lines: string[];
  /** Tips_Data 中缺失条目的元件类型，仅在降级时出现，供调用方输出日志 */
  missingType?: ComponentType;
}

/**
 * 解析提示卡内容。
 * - 有条目：位号与数值、烙铁温度、烙铁头、全部要点；diode_esd 且有极性说明时追加极性说明。
 * - 缺条目：仅返回位号与数值，并通过 missingType 返回缺失的类型名。
 */
export function resolveTip(component: Component, tips: Tips): ResolvedTip {
  const header = `${component.ref} ${component.value}`;
  const entry = tips[component.type];

  if (!entry) {
    return { lines: [header], missingType: component.type };
  }

  const lines: string[] = [
    header,
    `烙铁温度：${entry.temp_c} ℃`,
    `烙铁头：${entry.tip}`,
    ...entry.points,
  ];

  if (component.type === 'diode_esd' && entry.polarity_note) {
    lines.push(`极性：${entry.polarity_note}`);
  }

  return { lines };
}
