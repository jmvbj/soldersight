// 云端配置示例。复制为 remote_config.local.ts 后填写自己的值(scripts/setup 会自动复制)。
// remote_config.local.ts 已被 .gitignore 排除,请勿把真实地址与密钥提交到仓库。
// 字段含义:
//   provider    留空表示未配置;可填 'supabase'(Snap Cloud / Supabase REST,使用匿名密钥)或 'https'(URL 模板)
//   baseUrl     Supabase 项目地址,例如 https://<project>.supabase.co
//   anonKey     Supabase 匿名(anon)密钥,只能是匿名角色,切勿填写服务密钥
//   urlTemplate provider 为 'https' 时使用,含 {code} 占位符,例如 https://example.com/boards/{code}.json
// 全部留空表示未配置,Lens 将隐藏云端加载入口并只使用内置示例板。

export interface RemoteConfig {
    provider: '' | 'supabase' | 'https';
    baseUrl: string;
    anonKey: string;
    urlTemplate: string;
}

export const remoteConfig: RemoteConfig = {
    provider: '',
    baseUrl: '',
    anonKey: '',
    urlTemplate: '',
};
