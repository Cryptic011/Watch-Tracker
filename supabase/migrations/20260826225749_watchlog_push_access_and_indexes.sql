
    create index if not exists watchlog_push_deliveries_account_idx
      on public.watchlog_push_deliveries (account_id);

    create index if not exists watchlog_push_tests_account_idx
      on public.watchlog_push_tests (account_id);

    drop policy if exists watchlog_pin_accounts_deny_direct on public.watchlog_pin_accounts;
    create policy watchlog_pin_accounts_deny_direct
      on public.watchlog_pin_accounts for all to anon, authenticated
      using (false) with check (false);

    drop policy if exists watchlog_pin_library_deny_direct on public.watchlog_pin_library;
    create policy watchlog_pin_library_deny_direct
      on public.watchlog_pin_library for all to anon, authenticated
      using (false) with check (false);

    drop policy if exists watchlog_pin_sessions_deny_direct on public.watchlog_pin_sessions;
    create policy watchlog_pin_sessions_deny_direct
      on public.watchlog_pin_sessions for all to anon, authenticated
      using (false) with check (false);

    drop policy if exists watchlog_push_config_deny_direct on public.watchlog_push_config;
    create policy watchlog_push_config_deny_direct
      on public.watchlog_push_config for all to anon, authenticated
      using (false) with check (false);

    drop policy if exists watchlog_push_subscriptions_deny_direct on public.watchlog_push_subscriptions;
    create policy watchlog_push_subscriptions_deny_direct
      on public.watchlog_push_subscriptions for all to anon, authenticated
      using (false) with check (false);

    drop policy if exists watchlog_push_deliveries_deny_direct on public.watchlog_push_deliveries;
    create policy watchlog_push_deliveries_deny_direct
      on public.watchlog_push_deliveries for all to anon, authenticated
      using (false) with check (false);

    drop policy if exists watchlog_push_tests_deny_direct on public.watchlog_push_tests;
    create policy watchlog_push_tests_deny_direct
      on public.watchlog_push_tests for all to anon, authenticated
      using (false) with check (false);
  