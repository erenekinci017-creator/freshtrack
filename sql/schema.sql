-- =====================================================================
-- FreshTrack — database schema for Supabase (PostgreSQL)
-- Run once in: Supabase Dashboard → SQL Editor → New query → Run
--
-- Tables
--   profiles       one row per user (full name + role), linked to auth.users
--   products       one row per barcode (name, brand, category, image)
--   stock_batches  one row per delivered batch (aisle, quantity, expiry, status)
--
-- Security (Row Level Security)
--   * every signed-in store member can read products and batches
--   * every signed-in member can add batches, update quantities and dispose stock
--   * only managers can apply clearance discounts, delete records,
--     edit product master data or change roles
--   * new accounts are ALWAYS 'staff' (nobody can register as manager)
--   * new accounts must be APPROVED by a manager before they can see any data
-- =====================================================================

-- ---------- 1. profiles ----------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '',
  email       text,
  role        text not null default 'staff' check (role in ('manager', 'staff')),
  created_at  timestamptz not null default now()
);

-- ---------- 2. products ----------
create table public.products (
  id          bigint generated always as identity primary key,
  barcode     text not null unique check (barcode ~ '^[0-9]{8,14}$'),
  name        text not null check (length(trim(name)) > 0),
  brand       text,
  category    text not null check (category in ('Dairy', 'Bakery', 'Beverages', 'Packaged', 'Produce')),
  image_url   text,
  created_at  timestamptz not null default now()
);

-- ---------- 3. stock_batches ----------
create table public.stock_batches (
  id               bigint generated always as identity primary key,
  product_id       bigint not null references public.products (id) on delete restrict,
  added_by         uuid references public.profiles (id) on delete set null default auth.uid(),
  aisle_code       text not null check (aisle_code ~ '^[A-Za-z]{2,15}-[A-Za-z0-9]{1,4}$'),
  quantity         integer not null check (quantity between 0 and 9999),
  expiry_date      date not null,               -- pure DATE: no time zone shift (proposal mitigation)
  status           text not null default 'active' check (status in ('active', 'discounted', 'disposed')),
  discount_percent smallint check (discount_percent between 1 and 90),
  disposed_at      timestamptz,
  disposal_reason  text check (disposal_reason in ('Expired', 'Damaged packaging', 'Quality issue', 'Recalled')),
  disposed_by      uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- a discounted batch must have a percentage; a disposed batch must have a date and reason
  constraint discount_needs_percent check (status <> 'discounted' or discount_percent is not null),
  constraint disposal_needs_details check (status <> 'disposed' or (disposed_at is not null and disposal_reason is not null))
);

create index stock_batches_expiry_idx  on public.stock_batches (expiry_date);
create index stock_batches_status_idx  on public.stock_batches (status);
create index stock_batches_product_idx on public.stock_batches (product_id);

-- ---------- helper: is the current user a manager? ----------
-- security definer → reads profiles without being blocked by RLS (avoids policy recursion)
create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'manager');
$$;

-- ---------- trigger: create a profile for every new auth user ----------
-- The role is NOT taken from sign-up data, so nobody can register as a manager.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email, 'staff');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- trigger: business rules on batch updates ----------
create or replace function public.stock_batches_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();

  -- only managers may apply or change a clearance discount
  if new.status = 'discounted'
     and (old.status is distinct from 'discounted' or old.discount_percent is distinct from new.discount_percent)
     and not public.is_manager() then
    raise exception 'Only managers can apply clearance discounts.';
  end if;

  -- a disposed batch is final (only a manager can correct it)
  if old.status = 'disposed' and not public.is_manager() then
    raise exception 'Disposed batches cannot be changed.';
  end if;

  -- record who disposed the batch and when
  if new.status = 'disposed' and old.status <> 'disposed' then
    new.disposed_at := coalesce(new.disposed_at, now());
    new.disposed_by := auth.uid();
  end if;

  -- leaving the discounted state clears the percentage
  if new.status = 'active' then
    new.discount_percent := null;
  end if;

  return new;
end;
$$;

create trigger stock_batches_rules
  before update on public.stock_batches
  for each row execute function public.stock_batches_before_update();

-- ---------- Row Level Security ----------
alter table public.profiles      enable row level security;
alter table public.products      enable row level security;
alter table public.stock_batches enable row level security;

-- profiles: everyone signed in can see names; users edit only their own name; managers manage roles
create policy "profiles: read for members"     on public.profiles for select to authenticated using (true);
create policy "profiles: update own or manager" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_manager())
  with check (id = auth.uid() or public.is_manager());

-- column privileges: a normal user may only change full_name (role changes go through managers)
revoke update on public.profiles from authenticated;
grant  update (full_name) on public.profiles to authenticated;

-- products
create policy "products: read for members"   on public.products for select to authenticated using (true);
create policy "products: insert for members" on public.products for insert to authenticated with check (true);
create policy "products: update by manager"  on public.products for update to authenticated using (public.is_manager()) with check (public.is_manager());
create policy "products: delete by manager"  on public.products for delete to authenticated using (public.is_manager());

-- stock_batches
create policy "batches: read for members"   on public.stock_batches for select to authenticated using (true);
create policy "batches: insert own"         on public.stock_batches for insert to authenticated with check (added_by = auth.uid());
create policy "batches: update for members" on public.stock_batches for update to authenticated using (true) with check (true);
create policy "batches: delete by manager"  on public.stock_batches for delete to authenticated using (public.is_manager());

-- ---------- waste summary for the Waste Reports page (managers only) ----------
create or replace function public.category_waste_summary()
returns table (category text, active_units bigint, disposed_units bigint, disposed_batches bigint)
language sql
stable
security definer
set search_path = public
as $$
  select p.category,
         coalesce(sum(b.quantity) filter (where b.status <> 'disposed'), 0) as active_units,
         coalesce(sum(b.quantity) filter (where b.status =  'disposed'), 0) as disposed_units,
         count(*) filter (where b.status = 'disposed')                     as disposed_batches
  from public.products p
  join public.stock_batches b on b.product_id = p.id
  where public.is_manager()
  group by p.category
  order by p.category;
$$;

revoke execute on function public.category_waste_summary() from public, anon;
grant  execute on function public.category_waste_summary() to authenticated;

-- ---------- managers change a member's role (staff ↔ manager) ----------
create or replace function public.set_user_role(target_user uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_manager() then
    raise exception 'Only managers can change roles.';
  end if;
  if new_role not in ('manager', 'staff') then
    raise exception 'Unknown role: %', new_role;
  end if;
  if target_user = auth.uid() and new_role <> 'manager' then
    raise exception 'You cannot remove your own manager role.';
  end if;
  update public.profiles set role = new_role where id = target_user;
end;
$$;

revoke execute on function public.set_user_role(uuid, text) from public, anon;
grant  execute on function public.set_user_role(uuid, text) to authenticated;

-- ---------- table permissions for the Data API (signed-in users only) ----------
grant usage on schema public to authenticated;

grant select, insert, update, delete on public.products      to authenticated;
grant select, insert, update, delete on public.stock_batches to authenticated;
grant select                         on public.profiles      to authenticated;
grant update (full_name)             on public.profiles      to authenticated;

grant usage, select on all sequences in schema public to authenticated;

grant execute on function public.is_manager()                   to authenticated;
grant execute on function public.category_waste_summary()       to authenticated;
grant execute on function public.set_user_role(uuid, text)      to authenticated;

revoke all on public.products, public.stock_batches, public.profiles from anon;

-- ---------- Realtime: dashboard refreshes when batches change ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stock_batches'
     ) then
    alter publication supabase_realtime add table public.stock_batches;
  end if;
end;
$$;

-- ---------- new-member approval (same as sql/approval.sql) ----------
-- 1. the column: existing accounts become approved, new ones start unapproved
alter table public.profiles add column if not exists approved boolean;
update public.profiles set approved = true where approved is null;
alter table public.profiles alter column approved set default false;
alter table public.profiles alter column approved set not null;

-- 2. helper: is the signed-in user an approved member?
create or replace function public.is_approved()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and approved);
$$;

revoke execute on function public.is_approved() from public, anon;
grant  execute on function public.is_approved() to authenticated;

-- 3. Row Level Security: only approved members see and change data
drop policy if exists "profiles: read for members" on public.profiles;
create policy "profiles: read for members" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_approved());

drop policy if exists "products: read for members"   on public.products;
drop policy if exists "products: insert for members" on public.products;
create policy "products: read for members"   on public.products for select to authenticated using (public.is_approved());
create policy "products: insert for members" on public.products for insert to authenticated with check (public.is_approved());

drop policy if exists "batches: read for members"   on public.stock_batches;
drop policy if exists "batches: insert own"         on public.stock_batches;
drop policy if exists "batches: update for members" on public.stock_batches;
create policy "batches: read for members"   on public.stock_batches for select to authenticated using (public.is_approved());
create policy "batches: insert own"         on public.stock_batches for insert to authenticated
  with check (added_by = auth.uid() and public.is_approved());
create policy "batches: update for members" on public.stock_batches for update to authenticated
  using (public.is_approved()) with check (public.is_approved());

-- 4. managers approve a member (or take access away again)
create or replace function public.approve_user(target_user uuid, approve boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_manager() then
    raise exception 'Only managers can approve members.';
  end if;
  if target_user = auth.uid() and not approve then
    raise exception 'You cannot remove your own access.';
  end if;
  update public.profiles set approved = approve where id = target_user and role <> 'manager';
end;
$$;

revoke execute on function public.approve_user(uuid, boolean) from public, anon;
grant  execute on function public.approve_user(uuid, boolean) to authenticated;

-- 5. a member who is made manager is always approved
create or replace function public.set_user_role(target_user uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_manager() then
    raise exception 'Only managers can change roles.';
  end if;
  if new_role not in ('manager', 'staff') then
    raise exception 'Unknown role: %', new_role;
  end if;
  if target_user = auth.uid() and new_role <> 'manager' then
    raise exception 'You cannot remove your own manager role.';
  end if;
  update public.profiles
     set role = new_role,
         approved = case when new_role = 'manager' then true else approved end
   where id = target_user;
end;
$$;

-- ---------- after your first sign-up: make yourself manager ----------
-- Run this once with your own email (Supabase SQL Editor bypasses RLS):
-- update public.profiles set role = 'manager', approved = true
-- where id = (select id from auth.users where email = 'your-email@example.com');
