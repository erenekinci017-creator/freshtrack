-- =====================================================================
-- FreshTrack — table permissions for the Supabase Data API
-- New Supabase projects do not expose new tables to the API automatically.
-- These grants let SIGNED-IN users reach the tables; what each user may
-- actually do is still decided by the RLS policies in schema.sql.
-- Visitors who are not signed in (anon) get no access at all.
-- (Already included at the end of schema.sql; run this file only if you
--  ran an older schema.sql without it.)
-- =====================================================================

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
