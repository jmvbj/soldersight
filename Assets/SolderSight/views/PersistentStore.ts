// PersistentStore：把 global.persistentStorageSystem.store（GeneralDataStore）适配为 KeyValueStore
// API 依据：Support/StudioLib.d.ts 中 GeneralDataStore.getString/putString/remove 与 global.persistentStorageSystem
// （与 AnchorService.createStore 同一写法；AnchorService 保持不变，本文件供 ProgressService / SettingsPanel 复用）。
// getString 无值时返回空串，这里映射为 null。存储不可用时返回 null 并记日志，不抛错。

import { KeyValueStore } from '../logic/progressStore';

export function createPersistentStore(tag: string): KeyValueStore | null {
  try {
    const sys = global.persistentStorageSystem;
    if (sys === undefined || sys === null || sys.store === undefined || sys.store === null) {
      print('[' + tag + '] 警告：global.persistentStorageSystem.store 不可用，数据不会被保存');
      return null;
    }
    const s = sys.store;
    return {
      getString(key: string): string | null {
        const v = s.getString(key);
        return typeof v === 'string' && v.length > 0 ? v : null;
      },
      putString(key: string, value: string): void {
        s.putString(key, value);
      },
      remove(key: string): void {
        s.remove(key);
      },
    };
  } catch (e) {
    print('[' + tag + '] 警告：读取持久化存储失败，数据不会被保存：' + String(e));
    return null;
  }
}
