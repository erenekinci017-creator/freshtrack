-- =====================================================================
-- FreshTrack — new-member approval
-- Run ONCE in: Supabase → SQL Editor → New query → paste → Run
-- (Databases created with the latest schema.sql already contain this.)
--
-- What it does:
--   * adds profiles.approved (new sign-ups start as NOT approved)
--   * every account that already exists stays approved
--   * a member who is not approved cannot read or change any stock data
--     (enforced by Row Level Security, not only by the web page)
--   * managers approve sign-ups (or take access away) on the Team page
-- Safe to run twice.
-- =====================================================================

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
