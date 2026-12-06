// MockSource：预览器网络不可用时的云端数据源替身（任务 22.1，需求 20.4、20.5）
// 实现 logic/remoteLoader.ts 的 Fetcher 接口：对预设短码 DEMK23 返回 demo-small 的 Board_Data，其余短码返回 404。
// 不引用 Lens API，不含任何密钥；可选的延时由调用方注入，用于在预览中看到"加载中"的过程。

import { Fetcher, RemoteConfig } from '../logic/remoteLoader';
import { demoSmallBoard } from '../data/sample_boards';

/** 预设短码：Mock_Source 对它返回 demo-small */
export const MOCK_PRESET_CODE = 'DEMK23';

/** 给 buildRequest / loadRemoteBoard 用的占位配置（https 模板，只在本进程内被 MockSource 解析，不会发出网络请求） */
export const MOCK_CONFIG: RemoteConfig = {
  provider: 'https',
  baseUrl: '',
  anonKey: '',
  urlTemplate: 'https://mock.soldersight.invalid/boards/{code}.json',
};

/** 界面上显示的数据源标记（需求 20.5） */
export const DEMO_SOURCE_LABEL = 'Demo source';

export class MockSource implements Fetcher {
  /** @param delay 可选：返回前等待的函数（毫秒），用于演示加载过程；缺省立即返回 */
  constructor(private readonly delay?: (ms: number) => Promise<void>) {}

  async get(url: string, _headers: Record<string, string>, _timeoutMs: number): Promise<{ status: number; body: string }> {
    if (this.delay !== undefined) await this.delay(600);
    // 取 URL 最后一段并去掉 .json 后缀作为短码
    const tail = url.split('/').pop() || '';
    const code = tail.replace(/\.json$/i, '');
    if (code === MOCK_PRESET_CODE) {
      return { status: 200, body: JSON.stringify(demoSmallBoard) };
    }
    return { status: 404, body: '' };
  }
}
