
    create table if not exists public.watchlog_push_tests (
      id uuid primary key default gen_random_uuid(),
      account_id uuid not null references public.watchlog_pin_accounts(id) on delete cascade,
      title text not null,
      body text not null,
      due_at timestamptz not null,
      status text not null default 'pending'
        check (status in ('pending', 'sent', 'retry', 'failed')),
      attempts integer not null default 0,
      next_attempt_at timestamptz,
      sent_at timestamptz,
      last_error text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create index if not exists watchlog_push_tests_due_idx
      on public.watchlog_push_tests (status, due_at, next_attempt_at)
      where status in ('pending', 'retry');

    alter table public.watchlog_push_tests enable row level security;
    revoke all on table public.watchlog_push_tests from anon, authenticated;
  