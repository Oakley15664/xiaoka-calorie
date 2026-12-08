-- 小卡路里 雲端同步：每個人只看得到自己的紀錄
create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  coll text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, coll, id)
);
alter table public.records enable row level security;
drop policy if exists "own rows" on public.records;
create policy "own rows" on public.records for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.records to authenticated;
