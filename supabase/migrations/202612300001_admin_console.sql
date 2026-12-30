create table if not exists public.watchlog_admin_credentials (
  singleton boolean primary key default true check (singleton),
  owner_account_id uuid not null references public.watchlog_pin_accounts(id) on delete cascade,
  pin_salt text not null,
  pin_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.watchlog_admin_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  owner_account_id uuid not null references public.watchlog_pin_accounts(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists watchlog_admin_sessions_owner_idx on public.watchlog_admin_sessions(owner_account_id);

create table if not exists public.watchlog_admin_audit (
  id bigint generated always as identity primary key,
  owner_account_id uuid not null references public.watchlog_pin_accounts(id) on delete cascade,
  action text not null check (char_length(action) between 1 and 80),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists watchlog_admin_audit_created_idx on public.watchlog_admin_audit(created_at desc);

alter table public.watchlog_admin_credentials enable row level security;
alter table public.watchlog_admin_sessions enable row level security;
alter table public.watchlog_admin_audit enable row level security;

revoke all on public.watchlog_admin_credentials from anon, authenticated;
revoke all on public.watchlog_admin_sessions from anon, authenticated;
revoke all on public.watchlog_admin_audit from anon, authenticated;
