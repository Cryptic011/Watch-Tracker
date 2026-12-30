-- Serialize concurrent attempts and keep credential changes, revocation,
-- session issuance and audit entries in one transaction.
create function public.watchlog_admin_session(
  p_owner uuid, p_login text, p_token text, p_expected_hash text,
  p_verified boolean, p_previous text, p_new_hash text, p_new_salt text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  cred public.watchlog_admin_credentials%rowtype;
  stamp timestamptz;
  locked boolean;
  rotating boolean := p_previous is not null;
begin
  select * into cred from public.watchlog_admin_credentials where owner_account_id=p_owner for update;
  if not found then return jsonb_build_object('code','admin_locked'); end if;
  stamp := clock_timestamp();
  if not exists(select 1 from public.watchlog_pin_sessions where account_id=p_owner and token_hash=p_login and expires_at>stamp) then
    return jsonb_build_object('code','admin_locked');
  end if;
  if rotating then
    if not exists(select 1 from public.watchlog_admin_sessions where owner_account_id=p_owner and token_hash=p_previous and expires_at>stamp) then
      return jsonb_build_object('code','admin_locked');
    end if;
    update public.watchlog_admin_credentials set pin_salt=p_new_salt,pin_hash=p_new_hash where owner_account_id=p_owner;
  else
    if cred.pin_hash is distinct from p_expected_hash then return jsonb_build_object('code','admin_locked'); end if;
    if cred.locked_until>stamp then return jsonb_build_object('code','locked'); end if;
    if p_verified is not true then
      locked := cred.failed_attempts+1>=5;
      update public.watchlog_admin_credentials
        set failed_attempts=case when locked then 0 else failed_attempts+1 end,
            locked_until=case when locked then stamp+interval '15 minutes' end,updated_at=stamp
        where owner_account_id=p_owner;
      insert into public.watchlog_admin_audit(owner_account_id,action,detail)
        values(p_owner,'admin_pin_failed',jsonb_build_object('locked',locked));
      return jsonb_build_object('code',case when locked then 'locked' else 'invalid_pin' end);
    end if;
  end if;
  update public.watchlog_admin_credentials set failed_attempts=0,locked_until=null,updated_at=stamp where owner_account_id=p_owner;
  delete from public.watchlog_admin_sessions where owner_account_id=p_owner and (rotating or expires_at<=stamp);
  insert into public.watchlog_admin_sessions(token_hash,owner_account_id,expires_at) values(p_token,p_owner,stamp+interval '20 minutes');
  insert into public.watchlog_admin_audit(owner_account_id,action) values(p_owner,case when rotating then 'admin_pin_changed' else 'admin_unlocked' end);
  return jsonb_build_object('ok',true,'expiresAt',stamp+interval '20 minutes');
end; $$;

-- Count current title rows without downloading the contents of any library.
create function public.watchlog_admin_summary()
returns jsonb language sql stable security invoker set search_path='' as $$
  with recent as (
    select a.id,a.email,a.display_name as "displayName",a.created_at as "createdAt",
      l.revision,l.updated_at as "lastSync",
      (select count(*) from public.watchlog_pin_titles t where t.account_id=a.id) as "titleCount",
      (select count(*) from public.watchlog_pin_sessions s where s.account_id=a.id and s.expires_at>now()) as "activeSessions"
    from public.watchlog_pin_accounts a left join public.watchlog_pin_library l on l.account_id=a.id
    order by a.created_at desc,a.id limit 100
  )
  select jsonb_build_object('stats',jsonb_build_object(
    'accounts',(select count(*) from public.watchlog_pin_accounts),
    'titles',(select count(*) from public.watchlog_pin_titles),
    'activeSessions',(select count(*) from public.watchlog_pin_sessions where expires_at>now()),
    'accountsShown',count(*)),
    'users',coalesce(jsonb_agg(recent order by "createdAt" desc,id),'[]'::jsonb)) from recent;
$$;

revoke all on function public.watchlog_admin_session(uuid,text,text,text,boolean,text,text,text),public.watchlog_admin_summary() from public,anon,authenticated;
grant execute on function public.watchlog_admin_session(uuid,text,text,text,boolean,text,text,text),public.watchlog_admin_summary() to service_role;
