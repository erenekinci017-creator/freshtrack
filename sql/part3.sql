-- =====================================================================
-- FreshTrack — Part 3 database update
-- Run once in Supabase → SQL Editor (after schema.sql and grants.sql).
-- Safe to run again: every step checks whether it is already done.
--
--   1. profiles.email   → the Team page can show each member's email
--   2. new sign-ups     → email is copied into profiles automatically
--   3. Realtime         → dashboard & inventory refresh when a colleague
--                         adds, discounts or disposes a batch
-- =====================================================================

-- 1. email column on profiles (filled from auth.users)
alter table public.profiles add column if not exists email text;

update public.profiles p
set    email = u.email
from   auth.users u
where  u.id = p.id
  and  p.email is distinct from u.email;

-- 2. new users: copy full name AND email; role is still always 'staff'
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

-- 3. Realtime: publish changes of stock_batches (RLS still applies to every listener)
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
