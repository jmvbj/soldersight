// 输入模式判定（纯逻辑）。isEditor 由视图层从 global.deviceInfoSystem.isEditor() 取得后传入；
// 该全局缺失时视图层按 false 处理并记录日志。

export type InputMode = 'preview' | 'device';
export type ModeOverride = 'auto' | InputMode;

/** override 非 auto 时以其为准；否则编辑器为 preview，真机为 device */
export function resolveInputMode(isEditor: boolean, override: ModeOverride): InputMode {
  if (override === 'preview' || override === 'device') {
    return override;
  }
  return isEditor ? 'preview' : 'device';
}
