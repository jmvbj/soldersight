// 任务 4.1 的单元测试：坐标换算与数据加载校验
import { uvToBoardMm } from '../Assets/SolderSight/logic/coords';
import { BoardRepository, DataLoadError, TipsRepository } from '../Assets/SolderSight/logic/repository';

const makePad = () => ({ id: '1', u: 0.5, v: 0.5, w_mm: 0.9, h_mm: 0.6 });
const comp = (ref: string) => ({
  ref,
  value: '10k',
  footprint: 'R_0603',
  type: 'res_0603',
  group: 1,
  center: { u: 0.5, v: 0.5 },
  rotation: 0,
  pads: [makePad()],
});
const board = (n: number) => ({
  board: { width_mm: 50, height_mm: 50, x_min: 192.7, x_max: 242.7, y_min: 77.8, y_max: 127.8 },
  side: 'B.Cu',
  components: Array.from({ length: n }, (_, i) => comp(`R${i + 1}`)),
});
const silent = () => undefined;

describe('uvToBoardMm', () => {
  it('按边长缩放 UV', () => {
    expect(uvToBoardMm(0.5, 0.25, 50)).toEqual({ x: 25, y: 12.5 });
  });
  it('非法输入抛错', () => {
    expect(() => uvToBoardMm(NaN, 0, 50)).toThrow();
    expect(() => uvToBoardMm(0, 0, 0)).toThrow();
  });
});

describe('BoardRepository', () => {
  it('加载合法数据', () => {
    const repo = BoardRepository.fromObject('board.json', board(24), { logger: silent });
    expect(repo.getComponents()).toHaveLength(24);
    expect(repo.getComponent('R3')?.ref).toBe('R3');
  });
  it('JSON 解析失败时抛错并记录文件名', () => {
    const logs: string[] = [];
    expect(() =>
      BoardRepository.fromJson('board.json', '{bad', { logger: (m) => logs.push(m) }),
    ).toThrow(DataLoadError);
    expect(logs[0]).toContain('board.json');
  });
  it('元件数量不符、位号重复、含网络名均抛错', () => {
    // 数据自带 component_count 与实际数量不符
    const counted = { ...board(23), component_count: 24 };
    expect(() => BoardRepository.fromObject('b', counted, { logger: silent })).toThrow(
      /元件数量应为 24，实际为 23/,
    );
    // 显式传入 expectedComponentCount 优先于数据中的 component_count
    expect(() =>
      BoardRepository.fromObject('b', board(23), { expectedComponentCount: 24, logger: silent }),
    ).toThrow(/元件数量应为 24，实际为 23/);
    const dup = board(2);
    dup.components[1].ref = 'R1';
    expect(() =>
      BoardRepository.fromObject('b', dup, { expectedComponentCount: null, logger: silent }),
    ).toThrow(/重复/);
    const withNet = board(1) as any;
    withNet.components[0].pads[0].net = 'GND';
    expect(() =>
      BoardRepository.fromObject('b', withNet, { expectedComponentCount: null, logger: silent }),
    ).toThrow(/网络名/);
  });
  it('无 component_count 且未显式传入时不校验元件数', () => {
    const repo = BoardRepository.fromObject('b', board(23), { logger: silent });
    expect(repo.getComponents()).toHaveLength(23);
  });
  it('焊盘轻微溢出仅告警，严重溢出抛错', () => {
    const logs: string[] = [];
    const a = board(1);
    a.components[0].pads[0].u = 1.01;
    BoardRepository.fromObject('b', a, {
      expectedComponentCount: null,
      logger: (m) => logs.push(m),
    });
    expect(logs.some((l) => l.includes('告警'))).toBe(true);
    a.components[0].pads[0].u = 1.5;
    expect(() =>
      BoardRepository.fromObject('b', a, { expectedComponentCount: null, logger: silent }),
    ).toThrow(/超出板面/);
  });
});

describe('TipsRepository', () => {
  const ok = { res_0603: { temp_c: 320, tip: '尖头', points: ['先上锡'] } };
  it('加载合法数据，缺类型不报错', () => {
    const repo = TipsRepository.fromObject('tips.json', ok, { logger: silent });
    expect(repo.getEntry('res_0603')?.temp_c).toBe(320);
    expect(repo.getEntry('cap')).toBeUndefined();
  });
  it('烙铁头非法或 JSON 损坏时抛错', () => {
    expect(() =>
      TipsRepository.fromObject(
        'tips.json',
        { cap: { temp_c: 300, tip: '圆头', points: ['x'] } },
        { logger: silent },
      ),
    ).toThrow(/tip/);
    expect(() => TipsRepository.fromJson('tips.json', '', { logger: silent })).toThrow(
      DataLoadError,
    );
  });
});
