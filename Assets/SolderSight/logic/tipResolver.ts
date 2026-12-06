// TipResolver：根据元件与 Tips_Data 生成提示卡内容（纯逻辑，不依赖 Lens Studio）
// 所有焊接建议内容均来自 Tips_Data，此处只负责拼装，不硬编码建议。

import { Component, ComponentType, Language, TipEntry, TipShape, Tips } from './types';

/** 提示卡解析结果 */
export interface ResolvedTip {
  /** 提示卡逐行文本 */
  lines: string[];
  /** Tips_Data 中缺失条目的元件类型，仅在降级时出现，供调用方输出日志 */
  missingType?: ComponentType;
}

/** 烙铁头英文名 */
export const TIP_SHAPE_EN: Record<TipShape, string> = {
  尖头: 'Pointed',
  刀头: 'Chisel',
  马蹄头: 'Horseshoe',
};

/** 需要在提示卡中显示极性说明的元件类型（第一版仅 diode_esd，v2 增加电解电容） */
const POLARITY_TYPES: readonly ComponentType[] = ['diode_esd', 'cap_electrolytic'];

/** 取非空字符串数组，否则 undefined */
function nonEmptyList(v: string[] | undefined): string[] | undefined {
  return Array.isArray(v) && v.length > 0 ? v : undefined;
}

/** 取非空字符串，否则 undefined */
function nonEmptyText(v: string | undefined): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/** 按语言选择要点；所选语言缺失时使用另一种语言 */
function pickPoints(entry: TipEntry, lang: Language): string[] {
  const zh = nonEmptyList(entry.points);
  const en = nonEmptyList(entry.points_en);
  const picked = lang === 'en' ? (en ?? zh) : (zh ?? en);
  return picked ?? [];
}

/** 按语言选择极性说明；所选语言缺失时使用另一种语言 */
function pickPolarity(entry: TipEntry, lang: Language): string | undefined {
  const zh = nonEmptyText(entry.polarity_note);
  const en = nonEmptyText(entry.polarity_note_en);
  return lang === 'en' ? (en ?? zh) : (zh ?? en);
}

/**
 * 解析提示卡内容。
 * - 有条目：位号与数值、烙铁温度、烙铁头、全部要点；有极性的类型（diode_esd、cap_electrolytic）且有极性说明时追加极性说明。
 * - 缺条目：仅返回位号与数值，并通过 missingType 返回缺失的类型名。
 * - lang 缺省为 'zh'，与第一版输出完全一致；'en' 时使用英文标签与英文要点。
 */
export function resolveTip(component: Component, tips: Tips, lang: Language = 'zh'): ResolvedTip {
  const header = `${component.ref} ${component.value}`;
  const entry = tips[component.type];

  if (!entry) {
    return { lines: [header], missingType: component.type };
  }

  const lines: string[] =
    lang === 'en'
      ? [header, `Temp: ${entry.temp_c} °C`, `Tip: ${TIP_SHAPE_EN[entry.tip] ?? entry.tip}`]
      : [header, `烙铁温度：${entry.temp_c} ℃`, `烙铁头：${entry.tip}`];

  lines.push(...pickPoints(entry, lang));

  if (POLARITY_TYPES.includes(component.type)) {
    const note = pickPolarity(entry, lang);
    if (note !== undefined) {
      lines.push(`${lang === 'en' ? 'Polarity: ' : '极性：'}${note}`);
    }
  }

  return { lines };
}
