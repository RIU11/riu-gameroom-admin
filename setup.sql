-- RIUのゲーム制作部屋：フィードバックと直接連絡を受け取る表
-- Supabase の SQL Editor に全部貼って「Run」を押す（2回押しても大丈夫）

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('feedback', 'contact')),
  game text check (char_length(game) <= 60),
  category text check (char_length(category) <= 30),
  subject text check (char_length(subject) <= 120),
  body text not null check (char_length(body) between 1 and 4000),
  reply_email text check (reply_email is null or (char_length(reply_email) <= 200 and reply_email ~ '^[^@[:space:]]+@[^@[:space:]]+$')),
  status text not null default '未対応' check (status in ('未対応', '対応中', '済み')),
  note text check (char_length(note) <= 4000),
  answer text check (char_length(answer) <= 8000),
  answered_at timestamptz,
  shots text[] check (cardinality(shots) <= 3),
  info jsonb check (pg_column_size(info) <= 4000)
);
alter table public.messages add column if not exists shots text[] check (cardinality(shots) <= 3);
alter table public.messages add column if not exists info jsonb check (pg_column_size(info) <= 4000);
create index if not exists messages_created on public.messages (created_at desc);

-- 管理する人（最初に作ったアカウントが自動で入る）
create table if not exists public.admins (uid uuid primary key references auth.users on delete cascade);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where uid = auth.uid())
$$;

create or replace function public.first_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.admins) then insert into public.admins (uid) values (new.id); end if;
  return new;
end $$;
drop trigger if exists first_admin on auth.users;
create trigger first_admin after insert on auth.users for each row execute function public.first_admin();
-- もうアカウントがあるのに管理者がいないときは、いちばん古いアカウントを管理者にする
insert into public.admins (uid) select id from auth.users where not exists (select 1 from public.admins) order by created_at limit 1;

-- だれが何をできるか：サイトに来た人は「送る」だけ。読む・直す・消すは管理者だけ
alter table public.messages enable row level security;
alter table public.admins enable row level security;
drop policy if exists "だれでも送れる" on public.messages;
drop policy if exists "管理者だけ読める" on public.messages;
drop policy if exists "管理者だけ直せる" on public.messages;
drop policy if exists "管理者だけ消せる" on public.messages;
drop policy if exists "自分が管理者か見られる" on public.admins;
create policy "だれでも送れる" on public.messages for insert to anon, authenticated
  with check (status = '未対応' and answer is null and note is null and answered_at is null);
create policy "管理者だけ読める" on public.messages for select to authenticated using (public.is_admin());
create policy "管理者だけ直せる" on public.messages for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "管理者だけ消せる" on public.messages for delete to authenticated using (public.is_admin());
create policy "自分が管理者か見られる" on public.admins for select to authenticated using (uid = auth.uid());

revoke all on public.messages from anon, authenticated;
revoke all on public.admins from anon, authenticated;
grant insert (kind, game, category, subject, body, reply_email, shots, info) on public.messages to anon, authenticated;
grant select, update, delete on public.messages to authenticated;
grant select on public.admins to authenticated;
revoke execute on function public.is_admin() from anon;
revoke execute on function public.first_admin() from anon, authenticated;

-- 新しく届いたら、管理ページにすぐ出す
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;

-- スクリーンショットの置き場（外からは見えない。1枚 5MB まで、画像だけ）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shots', 'shots', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
drop policy if exists "だれでも画像を送れる" on storage.objects;
drop policy if exists "管理者だけ画像を見られる" on storage.objects;
drop policy if exists "管理者だけ画像を消せる" on storage.objects;
create policy "だれでも画像を送れる" on storage.objects for insert to anon, authenticated with check (bucket_id = 'shots');
create policy "管理者だけ画像を見られる" on storage.objects for select to authenticated using (bucket_id = 'shots' and public.is_admin());
create policy "管理者だけ画像を消せる" on storage.objects for delete to authenticated using (bucket_id = 'shots' and public.is_admin());
