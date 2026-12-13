-- Use the same account lock as recovery for credential writes and session
-- issuance. PBKDF2 stays in the Edge Function; the verified credential is
-- rechecked in the transaction that creates the session.
create function public.watchlog_create_pin_session(
  p_account uuid, p_pin_hash text, p_pin_salt text,
  p_token_hash text, p_expires_at timestamptz
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.watchlog_pin_accounts%rowtype; stamp timestamptz=clock_timestamp();
begin
  select * into a from public.watchlog_pin_accounts where id=p_account for update;
  if not found or a.pin_hash is distinct from p_pin_hash or a.pin_salt is distinct from p_pin_salt then
    return jsonb_build_object('ok',false,'code','invalid_login');
  end if;
  stamp=clock_timestamp();
  if a.locked_until>stamp then
    return jsonb_build_object('ok',false,'code','locked','retryAfter',greatest(1,ceil(extract(epoch from a.locked_until-stamp))::integer));
  end if;
  if p_token_hash is null or p_token_hash='' or p_expires_at is null or p_expires_at<=stamp then
    raise exception 'Invalid session';
  end if;
  update public.watchlog_pin_accounts set failed_attempts=0,locked_until=null,updated_at=stamp where id=a.id;
  delete from public.watchlog_pin_sessions where account_id=a.id and expires_at<=stamp;
  insert into public.watchlog_pin_sessions(token_hash,account_id,expires_at) values(p_token_hash,a.id,p_expires_at);
  return jsonb_build_object('ok',true);
end; $$;

revoke all on function public.watchlog_create_pin_session(uuid,text,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.watchlog_create_pin_session(uuid,text,text,text,timestamptz) to service_role;
