// AiHintService：可选的 AI 补充提示模块（需求 10.1~10.4）
//   - 联网且已启用时，向用户配置的 OpenAI 兼容接口请求一行"该元件的焊接小技巧"；
//   - 任何失败（未启用、未配置、无网络、超时、HTTP 错误、返回为空或含极性/方向内容）都返回空字符串，
//     不抛错、不显示错误文字，只在日志输出原因；
//   - 同一元件（按位号）成功结果缓存；同一元件的并发请求共用一次请求；
//   - AI 只做辅助：提示词禁止给出极性或方向判断，返回内容再做一次关键字过滤；
//   - 可拔插：本文件不被任何其它文件 import，删除后其余代码仍可编译；7.1 接线时用可选输入引用。
//
// 网络调用方式：InternetModule.fetch（见 specs-internet 技能的 DirectAI 示例），不依赖 RemoteServiceGateway 包。
// 工程当前未安装 RemoteServiceGateway，因此未走 RSG 路径。
//
// 需要用户手动配置（脚本内不含任何密钥）：
//   enabled = true；apiKey（OpenAI 兼容接口的密钥）；必要时修改 endpointUrl / model。
//   apiKey 为空时视为未配置。直连方式仅限原型演示，密钥不得提交到公开仓库。
//
// 对外接口：
//   requestHint(component, tip): Promise<string>   返回不超过 maxChars 字符的一行文字，失败返回 ""
//   isAvailable(): boolean                          已启用、已配置且当前有网络
//   clearCache()                                    清空缓存

import { Component as BoardComponent, TipEntry } from '../logic/types';

/** 提示词：只要焊接小技巧，禁止极性与方向 */
const SYSTEM_PROMPT =
  '你是电子焊接助手。只用一句中文给出该元件的焊接小技巧，不超过30个字，不加引号、编号或换行。' +
  '严禁涉及极性、方向、正负极、引脚1、朝向、反接等内容。';

/** 含这些词的返回内容一律丢弃（AI 不做方向判断） */
const FORBIDDEN_WORDS: readonly string[] = [
  '极性', '方向', '正极', '负极', '阳极', '阴极', '正负', '朝向', '反接', '反向', '正向',
  '引脚1', '1脚', '一脚', '缺口', '圆点', '箭头', 'pin1', 'pin 1', 'polarity', 'orientation', 'anode', 'cathode',
];

@component
export class AiHintService extends BaseScriptComponent {
  @input
  @hint('总开关，默认关闭；关闭时 requestHint 直接返回空字符串')
  enabled: boolean = false;

  @input
  @hint('OpenAI 兼容接口的密钥；留空表示未配置。不要提交到公开仓库')
  apiKey: string = '';

  @input
  @hint('聊天补全接口地址（OpenAI 兼容）')
  endpointUrl: string = 'https://api.openai.com/v1/chat/completions';

  @input
  @hint('模型名称')
  model: string = 'gpt-4o-mini';

  @input
  @hint('请求超时（秒），默认 4')
  timeoutSec: number = 4;

  @input
  @hint('返回文字的最大字符数，默认 40')
  maxChars: number = 40;

  private internetModule: InternetModule = require('LensStudio:InternetModule');
  /** 成功结果缓存，key = 元件位号 */
  private cache: Map<string, string> = new Map();
  /** 进行中的请求，key = 元件位号 */
  private pending: Map<string, Promise<string>> = new Map();

  onAwake(): void {
    // 无需订阅事件；所有工作在 requestHint 被调用时发生
  }

  /** 已启用、已配置密钥且当前有网络 */
  public isAvailable(): boolean {
    return this.enabled && !!this.apiKey && this.checkOnline();
  }

  public clearCache(): void {
    this.cache.clear();
  }

  /**
   * 请求一行补充说明。任何失败都返回空字符串，不抛错。
   * @param component 元件（位号、数值、封装、类型）
   * @param tip 该类型的焊接建议，可为 null
   */
  public async requestHint(component: BoardComponent | null | undefined, tip: TipEntry | null | undefined): Promise<string> {
    try {
      if (!component || !component.ref) {
        this.log('元件为空，跳过');
        return '';
      }
      if (!this.enabled) {
        this.log('未启用（enabled=false），跳过');
        return '';
      }
      if (!this.apiKey) {
        this.log('未配置 apiKey，跳过');
        return '';
      }
      if (!this.checkOnline()) {
        this.log('无网络，跳过');
        return '';
      }
      const cached = this.cache.get(component.ref);
      if (cached !== undefined) {
        return cached;
      }
      const inflight = this.pending.get(component.ref);
      if (inflight) {
        return await inflight;
      }
      const task = this.fetchWithTimeout(component, tip ?? null).then((text) => {
        if (text) {
          this.cache.set(component.ref, text);
        }
        return text;
      });
      this.pending.set(component.ref, task);
      try {
        return await task;
      } finally {
        this.pending.delete(component.ref);
      }
    } catch (err) {
      this.log('请求异常：' + err);
      return '';
    }
  }

  /** 查询网络状态；接口不可用时按无网络处理 */
  private checkOnline(): boolean {
    try {
      return global.deviceInfoSystem.isInternetAvailable();
    } catch (err) {
      this.log('读取网络状态失败：' + err);
      return false;
    }
  }

  /** 带超时的请求；超时或任何错误返回空字符串 */
  private fetchWithTimeout(component: BoardComponent, tip: TipEntry | null): Promise<string> {
    return new Promise<string>((resolve) => {
      let settled = false;
      const finish = (text: string): void => {
        if (!settled) {
          settled = true;
          resolve(text);
        }
      };
      const timer = this.createEvent('DelayedCallbackEvent');
      timer.bind(() => {
        this.log('请求超时（' + this.timeoutSec + ' 秒）：' + component.ref);
        finish('');
      });
      timer.reset(this.timeoutSec > 0 ? this.timeoutSec : 4);

      this.doFetch(component, tip)
        .then(finish)
        .catch((err) => {
          this.log('请求失败：' + err);
          finish('');
        })
        .then(() => {
          try {
            this.removeEvent(timer);
          } catch (err) {
            this.log('移除计时器失败：' + err);
          }
        });
    });
  }

  private async doFetch(component: BoardComponent, tip: TipEntry | null): Promise<string> {
    const userPrompt =
      '元件：' + component.value + '，封装：' + component.footprint + '，类型：' + component.type +
      (tip ? '，烙铁温度约' + tip.temp_c + '℃，烙铁头' + tip.tip : '') +
      '。请给一句焊接小技巧。';
    const response = await this.internetModule.fetch(this.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + this.apiKey,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.4,
        max_tokens: 80,
      }),
    });
    if (response.status !== 200) {
      this.log('HTTP 状态 ' + response.status + '：' + component.ref);
      return '';
    }
    const data = await response.json();
    const raw = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : '';
    const text = this.sanitize(typeof raw === 'string' ? raw : '');
    if (!text) {
      this.log('返回内容为空或被过滤：' + component.ref);
    }
    return text;
  }

  /** 合并为单行、去引号、过滤极性/方向内容、截断到 maxChars */
  private sanitize(raw: string): string {
    const oneLine = raw.replace(/[\r\n]+/g, ' ').replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '');
    if (!oneLine) {
      return '';
    }
    const lower = oneLine.toLowerCase();
    for (const word of FORBIDDEN_WORDS) {
      if (lower.indexOf(word) >= 0) {
        return '';
      }
    }
    const limit = this.maxChars > 0 ? Math.floor(this.maxChars) : 40;
    return oneLine.length > limit ? oneLine.substring(0, limit) : oneLine;
  }

  private log(msg: string): void {
    print('[AiHintService] ' + msg);
  }
}
