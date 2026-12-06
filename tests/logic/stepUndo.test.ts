// 第二版任务 7.1：undoLast / nextPad 基本行为单元测试
import { completePad, nextPad, padKey, selectTarget, setMode, undoLast } from '../../Assets/SolderSight/logic/stepController';
import { PadRef, StepState } from '../../Assets/SolderSight/logic/types';

const order: PadRef[] = [
  { ref: 'R1', padId: '1' },
  { ref: 'R1', padId: '2' },
  { ref: 'C1', padId: '1' },
];

const make = (): StepState => ({
  mode: 'beginner',
  order,
  groupOf: { 'R1:1': 1, 'R1:2': 1, 'C1:1': 2 },
  done: new Set<string>(),
  current: order[0],
});

describe('stepController 撤销', () => {
  test('nextPad 完成当前焊盘并推进，写入 history', () => {
    const s = nextPad(make());
    expect(s.done.has(padKey(order[0]))).toBe(true);
    expect(s.current).toEqual(order[1]);
    expect(s.history).toEqual([order[0]]);
  });

  test('undoLast 恢复 done 与 current，history 弹出', () => {
    const s0 = make();
    const s = undoLast(nextPad(s0));
    expect(s.done.size).toBe(0);
    expect(s.current).toEqual(order[0]);
    expect(s.history).toEqual([]);
  });

  test('history 缺失或为空时 undoLast 原样返回', () => {
    const s0 = make();
    expect(undoLast(s0)).toBe(s0);
    expect(undoLast({ ...s0, history: [] })).toEqual({ ...s0, history: [] });
  });

  test('current 为 null 时 nextPad 原样返回', () => {
    const s0: StepState = { ...make(), current: null };
    expect(nextPad(s0)).toBe(s0);
  });

  test('重复完成同一焊盘不重复记录；setMode 与 selectTarget 保留 history', () => {
    let s = completePad(make(), order[0]);
    s = completePad(s, order[0]);
    expect(s.history).toHaveLength(1);
    s = setMode(s, 'expert');
    s = selectTarget(s, order[2]);
    expect(s.history).toEqual([order[0]]);
    expect(s.current).toEqual(order[2]);
  });
});
