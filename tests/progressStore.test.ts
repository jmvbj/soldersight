import {
  KeyValueStore,
  applyRecord,
  clearProgress,
  loadAlignment,
  loadProgress,
  parseAlignment,
  parseProgress,
  progressKey,
  recordFromState,
  saveAlignment,
  saveProgress,
  serializeAlignment,
  serializeProgress,
} from '../Assets/SolderSight/logic/progressStore';
import { completePad, createState } from '../Assets/SolderSight/logic/stepController';
import { Board } from '../Assets/SolderSight/logic/types';

class MemStore implements KeyValueStore {
  m = new Map<string, string>();
  getString(k: string): string | null {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  putString(k: string, v: string): void {
    this.m.set(k, v);
  }
  remove(k: string): void {
    this.m.delete(k);
  }
}

const mkBoard = (refs: string[], id?: string): Board =>
  ({
    board_id: id,
    components: refs.map((ref, i) => ({
      ref,
      group: i,
      pads: [{ id: '1' }, { id: '2' }],
    })),
  }) as unknown as Board;

describe('progressStore', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('序列化往返等价', () => {
    const board = mkBoard(['R1', 'R2']);
    let s = createState(board);
    s = completePad(s, { ref: 'R1', padId: '1' });
    const r = recordFromState('b', s, 123);
    expect(parseProgress(serializeProgress(r))).toEqual(r);
  });

  it('恢复时只保留当前板存在的焊盘，并从第一个未完成焊盘继续', () => {
    const board = mkBoard(['R1', 'R2']);
    const fresh = createState(board);
    const out = applyRecord(
      board,
      fresh,
      { boardId: 'b', done: ['R1:1', 'GONE:9'], mode: 'expert', savedAt: 1 },
    );
    expect([...out.done]).toEqual(['R1:1']);
    expect(out.mode).toBe('expert');
    expect(out.current).toEqual({ ref: 'R1', padId: '2' });
    expect(out.history).toEqual([{ ref: 'R1', padId: '1' }]);
  });

  it('board_id 与记录不一致时不应用', () => {
    const board = mkBoard(['R1'], 'x');
    const fresh = createState(board);
    const out = applyRecord(board, fresh, { boardId: 'y', done: ['R1:1'], mode: 'beginner', savedAt: 1 });
    expect(out).toBe(fresh);
  });

  it('非法记录返回 null 且不抛出', () => {
    const bad = [null, '', 'not json', '[]', '{}', '{"boardId":"b","done":[1],"mode":"beginner","savedAt":1}',
      '{"boardId":"b","done":[],"mode":"x","savedAt":1}', '{"boardId":"b","done":[],"mode":"expert","savedAt":null}'];
    for (const t of bad) expect(parseProgress(t)).toBeNull();
    expect(parseAlignment('{"boardId":"b"}')).toBeNull();
  });

  it('按板隔离，清除只影响本板', () => {
    const st = new MemStore();
    saveProgress(st, { boardId: 'a', done: ['R1:1'], mode: 'beginner', savedAt: 1 });
    saveProgress(st, { boardId: 'b', done: ['R2:1'], mode: 'expert', savedAt: 2 });
    clearProgress(st, 'a');
    expect(loadProgress(st, 'a')).toBeNull();
    expect(loadProgress(st, 'b')?.done).toEqual(['R2:1']);
    expect(st.getString(progressKey('a'))).toBeNull();
  });

  it('对齐记录往返与存取', () => {
    const v = (x: number, y: number, z: number) => ({ x, y, z });
    const rec = {
      boardId: 'b',
      pose: { center: v(1, 2, 3), xAxis: v(1, 0, 0), zAxis: v(0, 0, 1), normal: v(0, 1, 0), ratio: 1.02 },
      anchorId: 'anc',
      savedAt: 5,
    };
    expect(parseAlignment(serializeAlignment(rec))).toEqual(rec);
    const st = new MemStore();
    saveAlignment(st, rec);
    expect(st.getString('soldersight.alignment.b')).not.toBeNull();
    expect(loadAlignment(st, 'b')).toEqual(rec);
    expect(loadAlignment(st, 'other')).toBeNull();
  });
});
