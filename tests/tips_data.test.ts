// tips.json 校验测试
// 校验 board.json 中出现的每种元件类型在 tips.json 中都有非空条目，烙铁头取值合法。
// Validates: Requirements 8.1, 8.2

import * as fs from 'fs';
import * as path from 'path';
import { COMPONENT_TYPES, TIP_SHAPES } from '../Assets/SolderSight/logic/types';
import { TipsRepository } from '../Assets/SolderSight/logic/repository';
import { tipsData } from '../Assets/SolderSight/data/tips_data';

const DATA_DIR = path.resolve(__dirname, '..', 'Assets', 'SolderSight', 'data');
const tipsText = fs.readFileSync(path.join(DATA_DIR, 'tips.json'), 'utf-8');
const boardText = fs.readFileSync(path.join(DATA_DIR, 'board.json'), 'utf-8');

const tipsJson = JSON.parse(tipsText) as Record<string, any>;
const boardJson = JSON.parse(boardText) as { components: { ref: string; type: string }[] };

/** board.json 中实际出现的元件类型（去重） */
const boardTypes = Array.from(new Set(boardJson.components.map((c) => c.type)));

describe('tips.json 校验', () => {
  it('board.json 至少包含一种元件类型，且均为合法类型', () => {
    expect(boardTypes.length).toBeGreaterThan(0);
    for (const t of boardTypes) {
      expect(COMPONENT_TYPES).toContain(t);
    }
  });

  it.each(boardTypes)('类型 %s 在 tips.json 中有非空条目', (type) => {
    const entry = tipsJson[type];
    expect(entry).toBeDefined();
    expect(typeof entry.temp_c).toBe('number');
    expect(Number.isFinite(entry.temp_c)).toBe(true);
    expect(entry.temp_c).toBeGreaterThan(0);
    expect(Array.isArray(entry.points)).toBe(true);
    expect(entry.points.length).toBeGreaterThan(0);
    for (const p of entry.points) {
      expect(typeof p).toBe('string');
      expect(p.trim()).not.toBe('');
    }
  });

  it('所有条目的烙铁头取值合法（尖头/刀头/马蹄头）', () => {
    const keys = Object.keys(tipsJson).filter((k) => !k.startsWith('_'));
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(TIP_SHAPES).toContain(tipsJson[k].tip);
    }
  });

  it('diode_esd 条目包含非空 polarity_note', () => {
    const note = tipsJson.diode_esd?.polarity_note;
    expect(typeof note).toBe('string');
    expect((note as string).trim()).not.toBe('');
  });

  it('包含用户审核声明（需求 8.5）', () => {
    expect(typeof tipsJson._draft_notice).toBe('string');
    expect(tipsJson._draft_notice).toContain('审核');
  });

  it('可通过 TipsRepository 加载，且覆盖 board.json 的全部类型', () => {
    const logs: string[] = [];
    const repo = TipsRepository.fromJson('tips.json', tipsText, {
      logger: (m) => logs.push(m),
    });
    for (const t of boardTypes) {
      expect(repo.getEntry(t as (typeof COMPONENT_TYPES)[number])).toBeDefined();
    }
    expect(logs).toEqual([]);
  });

  it('后备模块 tips_data.ts 与 tips.json 内容一致', () => {
    expect(tipsData).toEqual(tipsJson);
  });
});
