-- 劇組交通報帳：資料庫結構與權限
-- 用法：Supabase 專案 → SQL Editor → New query → 整份貼上 → Run（只需要執行一次）
--
-- 權限設計
--   組頭（建立專案的人）：看專案所有紀錄、核准／退回、修改或刪除任何紀錄、
--                        改專案設定、重新產生邀請連結、移除組員、刪除專案
--   組員（用邀請連結加入）：只能新增自己的紀錄、只看得到自己的紀錄、
--                        只能修改或刪除自己「尚未核准」的紀錄，不能改狀態
--   記錄人姓名由系統帶入，不能冒用別人名字。

create extension if not exists pgcrypto;

-- ───────── 資料表 ─────────
create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  invite_code text not null unique default encode(gen_random_bytes(8), 'hex'),
  rates       jsonb not null default '{"car":3,"scooter":2,"truck":4}',
  groups      text[] not null default array['美術組','製片組','器材組','場務組','服裝組','演員管理'],
  cash        jsonb not null default '{}',
  created_at  timestamptz not null default now()
);

create table public.members (
  project_id   uuid not null references public.projects(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '',
  role         text not null default 'member' check (role in ('owner','member')),
  joined_at    timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table public.records (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null default 'trip' check (kind in ('trip','parking')),
  date        date not null default current_date,
  grp         text not null default '',
  person      text not null default '',
  vehicle     text not null default 'car' check (vehicle in ('car','scooter','truck')),
  purpose     text not null default '',
  scene       text not null default '',
  props       text not null default '',
  toll        numeric not null default 0 check (toll >= 0),
  stops       jsonb not null default '[]',
  place       text not null default '',
  amount      numeric not null default 0 check (amount >= 0),
  time_range  text not null default '',
  photo       text,
  status      text not null default 'submitted' check (status in ('submitted','approved','returned')),
  note        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index records_project_idx on public.records(project_id);
create index records_user_idx on public.records(user_id);
create index members_user_idx on public.members(user_id);

-- ───────── 輔助函式（避免權限規則互相遞迴）─────────
create or replace function public.is_member(pid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from members where project_id = pid and user_id = auth.uid());
$$;

create or replace function public.is_owner(pid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from projects where id = pid and owner_id = auth.uid());
$$;

-- ───────── 觸發器：守住不能被竄改的欄位 ─────────
-- 建立專案時，組頭自動成為成員
create or replace function public.add_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into members (project_id, user_id, display_name, role)
  values (new.id, new.owner_id,
          coalesce((select raw_user_meta_data->>'name' from auth.users where id = new.owner_id), ''),
          'owner')
  on conflict do nothing;
  return new;
end $$;
create trigger projects_owner_member after insert on public.projects
  for each row execute function public.add_owner_member();

-- 專案擁有者不能被轉移；建立時強制為建立者本人
create or replace function public.projects_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
  else
    new.id := old.id;
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger projects_guard before insert or update on public.projects
  for each row execute function public.projects_guard();

-- 成員的角色與身分不能被改
create or replace function public.members_guard() returns trigger
language plpgsql as $$
begin
  new.project_id := old.project_id;
  new.user_id := old.user_id;
  new.role := old.role;
  new.joined_at := old.joined_at;
  return new;
end $$;
create trigger members_guard before update on public.members
  for each row execute function public.members_guard();

-- 紀錄：記錄人由系統帶入；組員改紀錄時狀態一律回到「待核准」
create or replace function public.records_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.status := 'submitted';
    new.note := '';
    new.created_at := now();
    select display_name into nm from members
      where project_id = new.project_id and user_id = auth.uid();
    new.person := coalesce(nm, '');
  else
    new.id := old.id;
    new.project_id := old.project_id;
    new.user_id := old.user_id;
    new.person := old.person;
    new.created_at := old.created_at;
    if not is_owner(old.project_id) then
      new.status := 'submitted';
      new.note := '';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger records_guard before insert or update on public.records
  for each row execute function public.records_guard();

-- ───────── 權限規則（Row Level Security）─────────
alter table public.projects enable row level security;
alter table public.members  enable row level security;
alter table public.records  enable row level security;

create policy "專案：成員可讀" on public.projects
  for select to authenticated using (owner_id = auth.uid() or is_member(id));
create policy "專案：登入者可建立自己的專案" on public.projects
  for insert to authenticated with check (owner_id = auth.uid());
create policy "專案：只有組頭可修改" on public.projects
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "專案：只有組頭可刪除" on public.projects
  for delete to authenticated using (owner_id = auth.uid());

create policy "成員：同專案可讀名單" on public.members
  for select to authenticated using (is_member(project_id));
create policy "成員：組頭可改名字" on public.members
  for update to authenticated using (is_owner(project_id));
create policy "成員：組頭可移除組員，組員可自行退出" on public.members
  for delete to authenticated
  using (role <> 'owner' and (is_owner(project_id) or user_id = auth.uid()));
-- 沒有 insert 規則：只能透過 join_project() 用邀請碼加入

create policy "紀錄：組頭看全部，組員只看自己的" on public.records
  for select to authenticated
  using (is_owner(project_id) or (user_id = auth.uid() and is_member(project_id)));
create policy "紀錄：成員新增自己的紀錄" on public.records
  for insert to authenticated
  with check (user_id = auth.uid() and is_member(project_id));
create policy "紀錄：組頭可改全部，組員只能改自己未核准的" on public.records
  for update to authenticated
  using (is_owner(project_id) or (user_id = auth.uid() and status <> 'approved' and is_member(project_id)))
  with check (is_owner(project_id) or user_id = auth.uid());
create policy "紀錄：組頭可刪全部，組員只能刪自己未核准的" on public.records
  for delete to authenticated
  using (is_owner(project_id) or (user_id = auth.uid() and status <> 'approved'));

-- ───────── 邀請碼 ─────────
-- 用邀請碼查專案名稱（加入前顯示確認畫面）
create or replace function public.project_by_code(code text)
returns table (id uuid, name text, owner_name text)
language sql security definer stable set search_path = public as $$
  select p.id, p.name,
         coalesce((select m.display_name from members m where m.project_id = p.id and m.role = 'owner'), '')
  from projects p where p.invite_code = code;
$$;

-- 用邀請碼加入專案
create or replace function public.join_project(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; nm text;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  select id into pid from projects where invite_code = code;
  if pid is null then raise exception '邀請連結無效或已更換'; end if;
  select coalesce(raw_user_meta_data->>'name', '') into nm from auth.users where id = auth.uid();
  insert into members (project_id, user_id, display_name) values (pid, auth.uid(), nm)
  on conflict do nothing;
  return pid;
end $$;

revoke all on function public.project_by_code(text) from public, anon;
revoke all on function public.join_project(text) from public, anon;
grant execute on function public.project_by_code(text) to authenticated;
grant execute on function public.join_project(text) to authenticated;

-- ───────── 停車單照片（Storage）─────────
-- 檔案路徑：專案ID/使用者ID/檔名.jpg
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false)
on conflict (id) do nothing;

create policy "照片：成員上傳到自己的資料夾" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );
create policy "照片：上傳者本人與組頭可看" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and ((storage.foldername(name))[2] = auth.uid()::text
         or public.is_owner(((storage.foldername(name))[1])::uuid))
  );
