// ProgressService：按 board_id 保存与恢复焊接进度（v2 需求 16.1、16.3、16.6、6.7；任务 15.1）
//
// 职责：
//   - restore(board, fresh)：启动或换板时读取本板记录并用 applyRecord 恢复（含模式）；无记录、记录非法、
//     board_id 不一致或存储不可用时原样返回 fresh；
//   - requestSave(boardId, state)：状态变化（完成 / 撤销 / 模式切换）后调用，0.5 秒内合并写入
//     （窗口内多次调用只写最后一次状态；窗口从第一次调用起算）；
//   - clear(boardId)：只删除本板记录，并取消尚未写入的保存；
//   - flush()：立即写入待保存状态（销毁时自动调用）。
// 存储不可用或读写抛错：记日志并降级为不保存，永不向调用方抛错。
//
// 生命周期：onAwake 只绑定事件；存储适配在首次使用时创建。

import { Board, StepState } from '../logic/types';
import {
  KeyValueStore,
  applyRecord,
  clearProgress,
  loadProgress,
  recordFromState,
  saveProgress,
} from '../logic/progressStore';
import { createPersistentStore } from './PersistentStore';

const TAG = 'ProgressService';
const DEFAULT_THROTTLE_S = 0.5;

function logMsg(msg: string): void {
  print('[' + TAG + '] ' + msg);
}

@component
export class ProgressService extends BaseScriptComponent {
  @input
  @hint('合并写入窗口（秒），需求 16.1 要求 0.5 秒内保存；非法值回退 0.5')
  throttleS: number = DEFAULT_THROTTLE_S;

  private store: KeyValueStore | null = null;
  private storeReady: boolean = false;
  private pending: { boardId: string; state: StepState } | null = null;
  private timer: DelayedCallbackEvent | null = null;
  private timerArmed: boolean = false;

  onAwake(): void {
    // onAwake 只绑定事件
    this.createEvent('OnDestroyEvent').bind(() => this.flush());
  }

  // ---------- 公开接口 ----------

  /** 恢复本板进度；任何失败都返回 fresh（从空进度开始） */
  restore(board: Board, fresh: StepState): StepState {
    try {
      const store = this.getStore();
      if (store === null) return fresh;
      const boardId = board.board_id;
      if (typeof boardId !== 'string' || boardId.length === 0) {
        logMsg('板子没有 board_id，不恢复进度');
        return fresh;
      }
      const rec = loadProgress(store, boardId);
      if (rec === null) {
        logMsg('无 ' + boardId + ' 的进度记录，从头开始');
        return fresh;
      }
      const s = applyRecord(board, fresh, rec);
      logMsg('已恢复 ' + boardId + ' 的进度：' + s.done.size + ' / ' + s.order.length + '，模式 ' + s.mode);
      return s;
    } catch (e) {
      logMsg('错误：恢复进度失败，从头开始：' + String(e));
      return fresh;
    }
  }

  /** 状态变化后调用；0.5 秒内合并写入最后一次状态 */
  requestSave(boardId: string, state: StepState): void {
    try {
      if (typeof boardId !== 'string' || boardId.length === 0) return;
      if (this.getStore() === null) return;
      this.pending = { boardId, state };
      if (this.timerArmed) return;
      if (this.timer === null) {
        const t = this.createEvent('DelayedCallbackEvent');
        t.bind(() => {
          this.timerArmed = false;
          this.flush();
        });
        this.timer = t;
      }
      const delay = isFinite(this.throttleS) && this.throttleS >= 0 ? this.throttleS : DEFAULT_THROTTLE_S;
      this.timerArmed = true;
      this.timer.reset(delay);
    } catch (e) {
      logMsg('错误：安排保存失败，本次不保存：' + String(e));
    }
  }

  /** 立即写入待保存状态；无待保存内容时什么也不做 */
  flush(): void {
    const p = this.pending;
    this.pending = null;
    if (p === null) return;
    try {
      const store = this.getStore();
      if (store === null) return;
      saveProgress(store, recordFromState(p.boardId, p.state, Date.now()));
    } catch (e) {
      logMsg('错误：写入进度失败，本次会话继续：' + String(e));
    }
  }

  /** 清除进度：只删本板记录，并丢弃尚未写入的保存 */
  clear(boardId: string): void {
    this.pending = null;
    if (this.timer !== null) {
      this.timer.enabled = false;
      this.timer = null;
      this.timerArmed = false;
    }
    try {
      const store = this.getStore();
      if (store === null) return;
      clearProgress(store, boardId);
      logMsg('已清除 ' + boardId + ' 的进度记录');
    } catch (e) {
      logMsg('错误：清除进度记录失败：' + String(e));
    }
  }

  // ---------- 内部 ----------

  private getStore(): KeyValueStore | null {
    if (!this.storeReady) {
      this.storeReady = true;
      this.store = createPersistentStore(TAG);
    }
    return this.store;
  }
}
