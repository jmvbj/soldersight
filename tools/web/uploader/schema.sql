-- SolderSight 云端板子表（Supabase / PostgreSQL）
-- 在你自己的 Supabase 项目的 SQL Editor 中执行。本仓库不含任何真实项目地址或密钥。
--
-- 设计（见 design.md 第 11 节）：
--   boards(code text primary key, board_json jsonb not null, created_at timestamptz default now())
--   匿名角色（anon）只授予 select 与 insert，不授予 update、delete。
--
-- 安全说明：
--   1. anon key 本来就是公开密钥（会出现在 Lens 与网页里），安全完全依赖 RLS，
--      因此 RLS 必须保持开启。千万不要把 service_role 密钥填进上传页或 Lens。
--   2. 匿名可 select 是设计前提：Lens 需要用 anon key 按短码读取。
--      短码空间为 32^6 ≈ 10^9，板子数据不含网络名。
--      注意：select 策略对整张表生效，持有 anon key 的人理论上能列出全部短码，
--      所以不要上传保密的设计。若需更强隔离，请改用私有项目与自建后端（超出本规格）。
--   3. 本脚本可重复执行（幂等）。

create table if not exists public.boards (
  code        text primary key,
  board_json  jsonb not null,
  created_at  timestamptz not null default now(),
  -- 短码格式与应用一致：6 位，字符集 ABCDEFGHJKLMNPQRSTUVWXYZ23456789
  constraint boards_code_format check (code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$'),
  -- 单条数据不超过 2,000,000 字节（与 Lens 端限制一致）
  constraint boards_size_limit check (octet_length(board_json::text) <= 2000000),
  -- 必须是对象，且含 components 数组（元件数上限由客户端与 Lens 端校验）
  constraint boards_shape check (
    jsonb_typeof(board_json) = 'object'
    and jsonb_typeof(board_json -> 'components') = 'array'
    and jsonb_array_length(board_json -> 'components') <= 500
  )
);

-- 主键已保证短码唯一；重复插入返回 HTTP 409，上传页据此重新生成短码。

alter table public.boards enable row level security;
-- 即使是表所有者也受 RLS 约束，防止误用
alter table public.boards force row level security;

-- 先收回所有权限，再只授予必要的
revoke all on public.boards from anon, authenticated;
grant select, insert on public.boards to anon;

drop policy if exists boards_anon_select on public.boards;
create policy boards_anon_select
  on public.boards
  for select
  to anon
  using (true);

drop policy if exists boards_anon_insert on public.boards;
create policy boards_anon_insert
  on public.boards
  for insert
  to anon
  with check (true);  -- 内容约束由上面的 check 约束保证

-- 没有为 anon 创建 update / delete 策略，也没有授予这两项权限：
-- 匿名请求修改或删除会被拒绝。

-- 可选：过期清理（默认不启用）。
-- 清理需要更高权限，只能由你在 SQL Editor 中手动执行或用 pg_cron 定时执行，匿名角色做不到：
--   delete from public.boards where created_at < now() - interval '90 days';
-- 若使用 pg_cron（需在 Supabase 中先启用该扩展）：
--   select cron.schedule('boards-expire', '0 3 * * *',
--     $$delete from public.boards where created_at < now() - interval '90 days'$$);
