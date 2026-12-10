-- Legacy Supabase Auth tables are no longer accessed by the public client.
-- Keep authenticated row-level CRUD for compatibility, but remove anon access
-- and privileges that bypass RLS or allow clients to create database objects.
revoke all on table public.watchlog_items, public.watchlog_profiles from anon;
revoke truncate, references, trigger on table public.watchlog_items, public.watchlog_profiles from authenticated;
