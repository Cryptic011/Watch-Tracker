create table if not exists public.watchlog_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default 'User',
  updated_at timestamptz not null default now()
);

create table if not exists public.watchlog_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists watchlog_items_user_id_idx on public.watchlog_items(user_id);

alter table public.watchlog_profiles enable row level security;
alter table public.watchlog_items enable row level security;

grant select, insert, update, delete on public.watchlog_profiles to authenticated;
grant select, insert, update, delete on public.watchlog_items to authenticated;

create policy "watchlog_profiles_select_own" on public.watchlog_profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "watchlog_profiles_insert_own" on public.watchlog_profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "watchlog_profiles_update_own" on public.watchlog_profiles for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "watchlog_profiles_delete_own" on public.watchlog_profiles for delete to authenticated using ((select auth.uid()) = user_id);

create policy "watchlog_items_select_own" on public.watchlog_items for select to authenticated using ((select auth.uid()) = user_id);
create policy "watchlog_items_insert_own" on public.watchlog_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "watchlog_items_update_own" on public.watchlog_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "watchlog_items_delete_own" on public.watchlog_items for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.watchlog_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.watchlog_profiles (user_id, email, display_name, updated_at)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), 'User'),
    now()
  )
  on conflict (user_id) do update set
    email = excluded.email,
    display_name = excluded.display_name,
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_watchlog on auth.users;
create trigger on_auth_user_created_watchlog
after insert on auth.users
for each row execute function public.watchlog_handle_new_user();