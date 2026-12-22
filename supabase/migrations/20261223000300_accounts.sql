-- Accounts. Supabase Auth checks passwords and sends codes. Everything a user owns is reached
-- through the sessions below, so ending one takes effect at once.

create function api.start_session(
  p_user uuid, p_token bytea, p_level text, p_seconds integer
) returns void
language sql security definer set search_path = '' as $$
  insert into app.sessions (token_hash, user_id, level, expires_at)
  values (p_token, p_user, p_level::app.session_level,
    now() + make_interval(secs => least(greatest(p_seconds, 60), 30 * 86400)))
$$;

create function api.end_session(p_session bytea) returns void
language sql security definer set search_path = '' as $$
  delete from app.sessions s where s.token_hash = p_session
$$;

-- Raises unless the session exists at this level. Returns the Supabase Auth user it belongs to.
create function api.session_user_id(p_session bytea, p_level text) returns uuid
language sql stable security definer set search_path = '' as $$
  select app.require_session(p_session, p_level::app.session_level)
$$;

-- Empty for an unknown address. The Worker then answers with believable made-up settings.
create function api.sign_in_settings(p_email_hash bytea)
returns table (kdf_salt bytea, kdf_memory integer, kdf_iterations integer)
language sql stable security definer set search_path = '' as $$
  select v.kdf_salt, v.kdf_memory, v.kdf_iterations
  from app.profiles p join app.vault_keys v using (user_id)
  where p.email_hash = p_email_hash
$$;

create function api.create_account(
  p_session bytea, p_email_hash bytea, p_account_ref text, p_kdf_salt bytea,
  p_kdf_memory integer, p_kdf_iterations integer, p_sealed_by_password bytea,
  p_sealed_by_recovery bytea, p_sealed_identity bytea, p_sealed_signing_key bytea,
  p_recipient text, p_signing_public_key bytea, p_recovery_token_hash bytea
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_session(p_session, 'verified');
begin
  insert into app.profiles (user_id, email_hash) values (v_user, p_email_hash);
  insert into app.vault_keys (
    user_id, account_ref, kdf_salt, kdf_memory, kdf_iterations, sealed_by_password,
    sealed_by_recovery, sealed_identity, sealed_signing_key, recipient, signing_public_key,
    recovery_token_hash)
  values (
    v_user, p_account_ref, p_kdf_salt, p_kdf_memory, p_kdf_iterations, p_sealed_by_password,
    p_sealed_by_recovery, p_sealed_identity, p_sealed_signing_key, p_recipient,
    p_signing_public_key, p_recovery_token_hash);
exception
  when unique_violation then
    raise exception 'account exists' using errcode = 'SH409';
  when check_violation then
    raise exception 'invalid vault' using errcode = 'SH400';
end
$$;

create function api.has_account(p_session bytea) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.vault_keys v where v.user_id = app.require_session(p_session, 'verified'))
$$;

create type api.vault as (
  account_ref text, sealed_vault_key bytea, sealed_identity bytea, sealed_signing_key bytea,
  recipient text, signing_public_key bytea, plan_id text
);

create function api.get_vault(p_session bytea) returns setof api.vault
language sql stable security definer set search_path = '' as $$
  select v.account_ref, v.sealed_by_password, v.sealed_identity, v.sealed_signing_key,
    v.recipient, v.signing_public_key, p.plan_id
  from app.vault_keys v join app.profiles p using (user_id)
  where v.user_id = app.require_session(p_session, 'full')
$$;

-- Empty when the recovery token is wrong.
create function api.get_vault_for_recovery(p_session bytea, p_recovery_token_hash bytea)
returns setof api.vault
language sql stable security definer set search_path = '' as $$
  select v.account_ref, v.sealed_by_recovery, v.sealed_identity, v.sealed_signing_key,
    v.recipient, v.signing_public_key, p.plan_id
  from app.vault_keys v join app.profiles p using (user_id)
  where v.user_id = app.require_session(p_session, 'verified')
    and v.recovery_token_hash = p_recovery_token_hash
$$;

-- Ends every other session. A caller with only a verified email must also hold the recovery token.
create function api.change_password(
  p_session bytea, p_recovery_token_hash bytea, p_kdf_salt bytea, p_kdf_memory integer,
  p_kdf_iterations integer, p_sealed_by_password bytea
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_session(
    p_session, case when p_recovery_token_hash is null then 'full' else 'verified' end::app.session_level);
begin
  update app.vault_keys v
  set kdf_salt = p_kdf_salt, kdf_memory = p_kdf_memory, kdf_iterations = p_kdf_iterations,
    sealed_by_password = p_sealed_by_password, updated_at = now()
  where v.user_id = v_user
    and (p_recovery_token_hash is null or v.recovery_token_hash = p_recovery_token_hash);
  if not found then
    raise exception 'wrong recovery key' using errcode = 'SH403';
  end if;
  update app.sessions s set level = 'full' where s.token_hash = p_session;
  delete from app.sessions s where s.user_id = v_user and s.token_hash <> p_session;
exception
  when check_violation then
    raise exception 'invalid vault' using errcode = 'SH400';
end
$$;

create function api.change_recovery_key(
  p_session bytea, p_sealed_by_recovery bytea, p_recovery_token_hash bytea
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.vault_keys v
  set sealed_by_recovery = p_sealed_by_recovery, recovery_token_hash = p_recovery_token_hash,
    updated_at = now()
  where v.user_id = app.require_session(p_session, 'full');
exception
  when check_violation then
    raise exception 'invalid vault' using errcode = 'SH400';
end
$$;

call app.secure_functions();
