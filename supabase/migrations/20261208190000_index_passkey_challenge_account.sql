-- Keep account-scoped passkey challenge lookups indexed as challenge volume grows.
-- This index is additive and does not modify or remove existing challenge data.
create index if not exists watchlog_passkey_challenges_account_id
  on public.watchlog_passkey_challenges (account_id);
