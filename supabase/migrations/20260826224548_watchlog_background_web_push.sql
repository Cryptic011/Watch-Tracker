
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists public.watchlog_push_config (
  singleton boolean primary key default true check (singleton),
  vapid_public_key text,
  vapid_private_key text,
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  last_scan_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.watchlog_push_config (singleton)
values (true)
on conflict (singleton) do nothing;

create table if not exists public.watchlog_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.watchlog_pin_accounts(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  expiration_time bigint,
  time_zone text not null default 'UTC',
  locale text not null default 'en',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists watchlog_push_subscriptions_account_idx
  on public.watchlog_push_subscriptions (account_id)
  where enabled;

create table if not exists public.watchlog_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.watchlog_push_subscriptions(id) on delete cascade,
  account_id uuid not null references public.watchlog_pin_accounts(id) on delete cascade,
  item_id text not null,
  event_key text not null,
  scheduled_for timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'retry', 'expired')),
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subscription_id, event_key)
);

create index if not exists watchlog_push_deliveries_retry_idx
  on public.watchlog_push_deliveries (status, next_attempt_at)
  where status in ('pending', 'retry');

alter table public.watchlog_push_config enable row level security;
alter table public.watchlog_push_subscriptions enable row level security;
alter table public.watchlog_push_deliveries enable row level security;

revoke all on table public.watchlog_push_config from anon, authenticated;
revoke all on table public.watchlog_push_subscriptions from anon, authenticated;
revoke all on table public.watchlog_push_deliveries from anon, authenticated;

create or replace function public.watchlog_trigger_reminder_scan()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_id bigint;
  secret_value text;
begin
  select cron_secret
    into secret_value
    from public.watchlog_push_config
   where singleton = true;

  if secret_value is null then
    raise exception 'WatchLog reminder cron secret is missing';
  end if;

  select net.http_post(
    url := 'https://okkwteywtgfsnlrjdyhv.supabase.co/functions/v1/watchlog-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-WatchLog-Cron', secret_value
    ),
    body := jsonb_build_object('action', 'process'),
    timeout_milliseconds := 10000
  ) into request_id;

  return request_id;
end;
$$;

revoke all on function public.watchlog_trigger_reminder_scan() from public, anon, authenticated;
grant execute on function public.watchlog_trigger_reminder_scan() to postgres, service_role;

select cron.schedule(
  'watchlog-background-reminders',
  '* * * * *',
  'select public.watchlog_trigger_reminder_scan();'
);
