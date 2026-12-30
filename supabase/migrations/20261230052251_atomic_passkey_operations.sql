-- Serialize passkey credential operations with PIN replacement. A challenge
-- or verified key from before a PIN reset must never create a new session/key.
create function public.watchlog_create_passkey_session(
  p_account uuid,p_credential text,p_public_key text,p_counter bigint,p_next_counter bigint,
  p_token_hash text,p_expires_at timestamptz
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.watchlog_pin_accounts where id=p_account for update;
  if not found then return false; end if;
  update public.watchlog_passkeys set counter=p_next_counter,last_used_at=clock_timestamp()
    where account_id=p_account and id=p_credential and public_key=p_public_key and counter=p_counter;
  if not found then return false; end if;
  begin
    delete from public.watchlog_pin_sessions where account_id=p_account and expires_at<=clock_timestamp();
  exception when others then
    -- Housekeeping must not prevent a successfully verified sign-in.
    null;
  end;
  insert into public.watchlog_pin_sessions(token_hash,account_id,expires_at)
    values(p_token_hash,p_account,p_expires_at);
  return true;
end $$;

create function public.watchlog_create_passkey_challenge(
  p_account uuid,p_login text,p_pin_hash text,p_pin_salt text,p_challenge text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare challenge_id uuid;
begin
  perform 1 from public.watchlog_pin_accounts where id=p_account and pin_hash=p_pin_hash and pin_salt=p_pin_salt
     and (locked_until is null or locked_until<=clock_timestamp()) for update;
  if not found then return null; end if;
  perform 1 from public.watchlog_pin_sessions where account_id=p_account and token_hash=p_login
     and expires_at>clock_timestamp() for update;
  if not found then return null; end if;
  insert into public.watchlog_passkey_challenges(account_id,challenge,kind,expires_at)
     values(p_account,p_challenge,'registration',clock_timestamp()+interval '5 minutes') returning id into challenge_id;
  return challenge_id;
end $$;

create function public.watchlog_register_passkey(
  p_account uuid,p_login text,p_challenge_id uuid,p_challenge text,p_credential jsonb
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.watchlog_pin_accounts where id=p_account for update;
  if not found then return false; end if;
  perform 1 from public.watchlog_pin_sessions where account_id=p_account and token_hash=p_login
     and expires_at>clock_timestamp() for update;
  if not found then return false; end if;
  delete from public.watchlog_passkey_challenges where account_id=p_account and id=p_challenge_id
     and challenge=p_challenge and kind='registration' and expires_at>clock_timestamp();
  if not found then return false; end if;
  if (select count(*) from public.watchlog_passkeys where account_id=p_account)>=10 then return false; end if;
  insert into public.watchlog_passkeys(id,account_id,public_key,counter,transports,device_type,backed_up,label)
    values(p_credential->>'id',p_account,p_credential->>'public_key',(p_credential->>'counter')::bigint,
      p_credential->'transports',p_credential->>'device_type',(p_credential->>'backed_up')::boolean,'Passkey');
  return true;
end $$;
revoke all on function public.watchlog_create_passkey_session(uuid,text,text,bigint,bigint,text,timestamptz),
  public.watchlog_create_passkey_challenge(uuid,text,text,text,text),
  public.watchlog_register_passkey(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.watchlog_create_passkey_session(uuid,text,text,bigint,bigint,text,timestamptz),
  public.watchlog_create_passkey_challenge(uuid,text,text,text,text),
  public.watchlog_register_passkey(uuid,text,uuid,text,jsonb) to service_role;

-- Cover owner foreign keys without removing any currently installed indexes.
create index if not exists watchlog_admin_audit_owner_idx on public.watchlog_admin_audit(owner_account_id);
create index if not exists watchlog_admin_credentials_owner_idx on public.watchlog_admin_credentials(owner_account_id);
