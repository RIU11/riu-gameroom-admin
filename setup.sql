-- RIUのゲーム制作部屋：フィードバックと直接連絡を受け取る表
-- Supabase の SQL Editor に全部貼って「Run」を押す（何回押しても大丈夫）
-- サイトに来た人は「送る」だけ。読む・回答するのは、管理ページの合い鍵を持っている人だけ（Edge Function「admin」が確かめる）

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('feedback', 'contact')),
  game text check (char_length(game) <= 60),
  category text check (char_length(category) <= 30),
  subject text check (char_length(subject) <= 120),
  body text not null check (char_length(body) between 1 and 4000),
  reply_email text check (reply_email is null or (char_length(reply_email) <= 200 and reply_email ~ '^[^@[:space:]]+@[^@[:space:]]+$')),
  shots text[] check (cardinality(shots) <= 3),
  info jsonb check (pg_column_size(info) <= 4000),
  answer text check (char_length(answer) <= 8000),
  answered_at timestamptz
);
alter table public.messages add column if not exists shots text[];
alter table public.messages add column if not exists info jsonb;
alter table public.messages add column if not exists answer text;
alter table public.messages add column if not exists answered_at timestamptz;
create index if not exists messages_created on public.messages (created_at desc);

-- 管理ページの合い鍵（の指紋）。だれも読めない
create table if not exists public.admin_key (id int primary key default 1 check (id = 1), hash text not null, created_at timestamptz not null default now());

alter table public.messages enable row level security;
alter table public.admin_key enable row level security;
drop policy if exists "だれでも送れる" on public.messages;
create policy "だれでも送れる" on public.messages for insert to anon, authenticated with check (answer is null and answered_at is null);
revoke all on public.messages from anon, authenticated;
revoke all on public.admin_key from anon, authenticated;
grant insert (kind, game, category, subject, body, reply_email, shots, info) on public.messages to anon, authenticated;

-- 前の形（ログインつき）で作っていたら、いらない物を消す
drop policy if exists "管理者だけ読める" on public.messages;
drop policy if exists "管理者だけ直せる" on public.messages;
drop policy if exists "管理者だけ消せる" on public.messages;
drop trigger if exists first_admin on auth.users;
drop function if exists public.first_admin();

-- スクリーンショットの置き場（外からは見えない。1枚 5MB まで、画像だけ）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shots', 'shots', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
drop policy if exists "だれでも画像を送れる" on storage.objects;
drop policy if exists "管理者だけ画像を見られる" on storage.objects;
drop policy if exists "管理者だけ画像を消せる" on storage.objects;
create policy "だれでも画像を送れる" on storage.objects for insert to anon, authenticated with check (bucket_id = 'shots');
