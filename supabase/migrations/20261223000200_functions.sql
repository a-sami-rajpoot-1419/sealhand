-- The complete database surface of the Worker. Every function pins search_path and takes typed
-- parameters, so no caller-supplied text is ever parsed as SQL.
--
-- Failures raise SQLSTATE SHnnn, which the Worker maps to its public error codes. Anything that
-- must survive the failure (a counted wrong password) is returned as a status instead, because
-- raising would roll it back.

create function api.hit_rate_limit(
  p_key bytea, p_action text, p_max integer, p_window_seconds integer
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into app.rate_limits as r (key_hash, action, window_start)
  values (p_key, p_action, v_window)
  on conflict (key_hash, action, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  if v_hits <= p_max then
    return 0;
  end if;
  return greatest(1, ceil(extract(
    epoch from v_window + make_interval(secs => p_window_seconds) - now()))::integer);
end
$$;

-- Sessions ----------------------------------------------------------------------------------

-- Every account function starts here. Callers present a session, never a user id.
create function app.require_session(p_session bytea, p_level app.session_level) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  select s.user_id into v_user from app.sessions s
  where s.token_hash = p_session and s.expires_at > now() and s.level >= p_level;
  if not found then
    raise exception 'no session' using errcode = 'SH401';
  end if;
  return v_user;
end
$$;

-- Shares ------------------------------------------------------------------------------------

-- Largest age file that a plaintext of p_bytes can become: 16 bytes per 64 KiB, plus a header.
create function app.max_ciphertext(p_bytes bigint) returns bigint
language sql immutable set search_path = '' as $$
  select p_bytes + (p_bytes / 65536 + 1) * 16 + 4096
$$;

create function api.create_share(
  p_id text, p_session bytea, p_sender_hash bytea, p_manage_hash bytea, p_link_hash bytea,
  p_access_hash bytea, p_password_salt bytea, p_sealed_identity bytea, p_sealed_label bytea,
  p_size bigint, p_part_count integer, p_max_opens integer, p_age_seconds integer
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := case when p_session is not null then app.require_session(p_session, 'full') end;
  v_plan app.plans;
  v_active bigint;
  v_expires timestamptz := now() + make_interval(secs => p_age_seconds);
begin
  select pl.* into v_plan from app.plans pl
  where pl.id = case when v_owner is null then 'anonymous'
    else (select p.plan_id from app.profiles p where p.user_id = v_owner) end;
  if not found then
    raise exception 'no plan' using errcode = 'SH403';
  end if;
  if p_size > app.max_ciphertext(v_plan.max_file_bytes) then
    raise exception 'file too large' using errcode = 'SH413';
  end if;
  if p_age_seconds is null or p_age_seconds not between 300 and v_plan.max_age_seconds then
    raise exception 'bad lifetime' using errcode = 'SH400';
  end if;
  if p_part_count <> ceil(p_size / (5 * 1024 * 1024)::numeric) then
    raise exception 'bad part count' using errcode = 'SH400';
  end if;

  -- One sender's requests queue here, so parallel ones cannot all pass the same quota check.
  perform pg_advisory_xact_lock(
    hashtextextended(coalesce(v_owner::text, encode(p_sender_hash, 'hex')), 0));
  select coalesce(sum(s.size_bytes), 0) into v_active from app.shares s
  where s.blobs_deleted_at is null
    and case when v_owner is null then s.owner_id is null and s.sender_hash = p_sender_hash
        else s.owner_id = v_owner end;
  if v_active + p_size > app.max_ciphertext(v_plan.max_active_bytes) then
    raise exception 'sender quota' using errcode = 'SH429';
  end if;

  update app.usage u set bytes = u.bytes + p_size
  where u.metric = 'storage' and u.bytes + p_size <= u.max_bytes;
  if not found then
    raise exception 'storage full' using errcode = 'SH507';
  end if;

  insert into app.shares (
    id, owner_id, sender_hash, manage_token_hash, link_token_hash, access_token_hash,
    password_salt, sealed_identity, sealed_label, size_bytes, part_count, max_opens,
    upload_deadline, expires_at)
  values (
    p_id, v_owner, p_sender_hash, p_manage_hash, p_link_hash, p_access_hash, p_password_salt,
    p_sealed_identity, p_sealed_label, p_size, p_part_count, p_max_opens,
    least(v_expires, now() + interval '1 hour'), v_expires);
  return v_expires;
exception
  when unique_violation then
    raise exception 'share exists' using errcode = 'SH409';
  when check_violation then
    raise exception 'invalid share' using errcode = 'SH400';
end
$$;

-- Checked before the Worker accepts a part's bytes. Returns the exact size that part must have.
create function api.check_part(p_id text, p_manage_hash bytea, p_part integer) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v app.shares;
begin
  select * into v from app.shares s
  where s.id = p_id and s.manage_token_hash = p_manage_hash
    and s.state = 'uploading' and s.upload_deadline > now();
  if not found or p_part not between 0 and v.part_count - 1 then
    raise exception 'no such upload' using errcode = 'SH404';
  end if;
  return least(5 * 1024 * 1024, v.size_bytes - p_part::bigint * 5 * 1024 * 1024)::integer;
end
$$;

create function api.record_part(
  p_id text, p_manage_hash bytea, p_part integer, p_size integer
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Holds off complete_share, so a part cannot change after the file is marked ready.
  perform 1 from app.shares s
  where s.id = p_id and s.manage_token_hash = p_manage_hash and s.state = 'uploading'
  for share;
  if not found then
    raise exception 'no such upload' using errcode = 'SH404';
  end if;
  if p_size is distinct from api.check_part(p_id, p_manage_hash, p_part) then
    raise exception 'wrong part size' using errcode = 'SH400';
  end if;
  insert into app.share_parts (share_id, part_number, size_bytes)
  values (p_id, p_part, p_size)
  on conflict (share_id, part_number) do nothing;
end
$$;

create function api.complete_share(p_id text, p_manage_hash bytea, p_sealed_metadata bytea)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v app.shares;
begin
  select * into v from app.shares s
  where s.id = p_id and s.manage_token_hash = p_manage_hash for update;
  if not found or v.state not in ('uploading', 'ready') then
    raise exception 'no such upload' using errcode = 'SH404';
  end if;
  if v.state = 'ready' then
    -- A retry after a lost response succeeds; a different file does not.
    if v.sealed_metadata is distinct from p_sealed_metadata then
      raise exception 'already complete' using errcode = 'SH409';
    end if;
    return;
  end if;
  if v.upload_deadline <= now() then
    raise exception 'upload expired' using errcode = 'SH410';
  end if;
  if (select count(*) from app.share_parts p where p.share_id = p_id) <> v.part_count then
    raise exception 'parts missing' using errcode = 'SH409';
  end if;
  update app.shares s set state = 'ready', sealed_metadata = p_sealed_metadata where s.id = p_id;
end
$$;

-- What a link holder sees before opening. Reading this never uses up the link.
create function api.peek_share(p_id text, p_link_hash bytea)
returns table (
  status text, needs_password boolean, password_salt bytea, size_bytes bigint,
  expires_at timestamptz, opens_left integer, retry_after integer)
language sql stable security definer set search_path = '' as $$
  select
    case when s.state = 'ready' and s.expires_at > now() then 'ready' else 'gone' end,
    s.password_salt is not null, s.password_salt, s.size_bytes, s.expires_at,
    s.max_opens - s.opens,
    greatest(0, ceil(extract(epoch from s.locked_until - now())))::integer
  from app.shares s
  where s.id = p_id and s.link_token_hash = p_link_hash and s.state <> 'uploading'
$$;

-- status: ok, not_found, gone, wrong_password or locked.
create function api.open_share(
  p_id text, p_link_hash bytea, p_access_hash bytea, p_grant_hash bytea
) returns table (
  status text, retry_after integer, sealed_identity bytea, sealed_metadata bytea,
  size_bytes bigint, part_count integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v app.shares;
  v_failed integer;
begin
  -- The row lock makes simultaneous opens take turns, so a one-time link opens once.
  select * into v from app.shares s
  where s.id = p_id and s.link_token_hash = p_link_hash and s.state <> 'uploading'
  for update;
  if not found then
    return query select 'not_found', 0, null::bytea, null::bytea, null::bigint, null::integer;
    return;
  end if;
  if v.state <> 'ready' or v.expires_at <= now() then
    return query select 'gone', 0, null::bytea, null::bytea, null::bigint, null::integer;
    return;
  end if;
  if v.locked_until > now() then
    return query select 'locked', ceil(extract(epoch from v.locked_until - now()))::integer,
      null::bytea, null::bytea, null::bigint, null::integer;
    return;
  end if;
  if v.access_token_hash <> p_access_hash then
    v_failed := v.failed_attempts + 1;
    -- Every fifth miss locks the link, doubling from one minute up to a day.
    update app.shares s set failed_attempts = v_failed,
      locked_until = case when v_failed % 5 = 0
        then now() + least(interval '1 day', interval '1 minute' * power(2, least(v_failed / 5 - 1, 12)))
        end
    where s.id = p_id;
    return query select 'wrong_password', 0, null::bytea, null::bytea, null::bigint, null::integer;
    return;
  end if;

  update app.shares s set opens = s.opens + 1, failed_attempts = 0, locked_until = null,
    state = case when s.opens + 1 >= s.max_opens then 'consumed'::app.share_state else s.state end
  where s.id = p_id;
  insert into app.share_grants (token_hash, share_id, expires_at)
  values (p_grant_hash, p_id, now() + interval '30 minutes');
  return query select 'ok', 0, v.sealed_identity, v.sealed_metadata, v.size_bytes, v.part_count;
end
$$;

-- Authorises one part download, charges it to the monthly traffic budget and returns its size.
create function api.use_grant(p_id text, p_grant_hash bytea, p_part integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_size integer;
begin
  select p.size_bytes into v_size
  from app.share_grants g
  join app.shares s on s.id = g.share_id
  join app.share_parts p on p.share_id = s.id and p.part_number = p_part
  where g.token_hash = p_grant_hash and g.share_id = p_id and g.expires_at > now()
    and s.state in ('ready', 'consumed') and s.blobs_deleted_at is null;
  if not found then
    raise exception 'no grant' using errcode = 'SH404';
  end if;
  insert into app.usage as u (metric, period, bytes, max_bytes)
  values ('egress', date_trunc('month', now() at time zone 'utc')::date, v_size,
    4500::bigint * 1024 * 1024)
  on conflict (metric, period) do update set bytes = u.bytes + excluded.bytes
    where u.bytes + excluded.bytes <= u.max_bytes;
  if not found then
    raise exception 'traffic budget spent' using errcode = 'SH507';
  end if;
  return v_size;
end
$$;

-- The sender proves control with the manage token, or by being the signed-in owner.
create function api.revoke_share(p_id text, p_manage_hash bytea, p_session bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := case when p_session is not null then app.require_session(p_session, 'full') end;
begin
  update app.shares s set state = 'revoked'
  where s.id = p_id and (s.manage_token_hash = p_manage_hash or s.owner_id = v_owner)
    and s.state in ('uploading', 'ready', 'consumed', 'revoked');
  if not found then
    raise exception 'no such share' using errcode = 'SH404';
  end if;
end
$$;

create function api.list_shares(p_session bytea, p_before timestamptz, p_limit integer)
returns table (
  id text, state text, sealed_label bytea, size_bytes bigint, opens integer, max_opens integer,
  has_password boolean, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id,
    case when s.state in ('ready', 'uploading') and s.expires_at <= now() then 'expired'
      else s.state::text end,
    s.sealed_label, s.size_bytes, s.opens, s.max_opens, s.password_salt is not null,
    s.created_at, s.expires_at
  from app.shares s
  where s.owner_id = app.require_session(p_session, 'full') and (p_before is null or s.created_at < p_before)
  order by s.created_at desc
  limit least(greatest(p_limit, 1), 100)
$$;

-- However an account is deleted, its links stop at once and cleanup removes the stored parts.
create function app.revoke_shares_of_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update app.shares s set state = 'revoked', sealed_label = null
  where s.owner_id = old.user_id and s.blobs_deleted_at is null;
  return old;
end
$$;
create trigger revoke_shares before delete on app.profiles
  for each row execute function app.revoke_shares_of_profile();

-- Cleanup -----------------------------------------------------------------------------------

-- Lists shares whose stored parts should go. A used-up link keeps its parts while a grant lives.
create function api.expired_shares(p_limit integer)
returns table (id text, part_count integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  update app.shares s set state = 'expired'
  where s.state in ('ready', 'uploading') and s.blobs_deleted_at is null
    and (s.expires_at <= now() or (s.state = 'uploading' and s.upload_deadline <= now()));
  return query
    select s.id, s.part_count from app.shares s
    where s.blobs_deleted_at is null and s.state in ('expired', 'revoked', 'consumed')
      and (s.state = 'revoked' or not exists (
        select 1 from app.share_grants g where g.share_id = s.id and g.expires_at > now()))
    order by s.expires_at
    limit least(greatest(p_limit, 1), 100);
end
$$;

-- Called only after storage confirms deletion, so freed space is never counted twice or early.
create function api.confirm_deleted(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_size bigint;
begin
  update app.shares s set blobs_deleted_at = now()
  where s.id = p_id and s.blobs_deleted_at is null
    and s.state in ('expired', 'revoked', 'consumed')
  returning s.size_bytes into v_size;
  if found then
    update app.usage u set bytes = greatest(0, u.bytes - v_size) where u.metric = 'storage';
  end if;
end
$$;

create function api.prune() returns void
language sql security definer set search_path = '' as $$
  delete from app.rate_limits r where r.window_start < now() - interval '2 days';
  delete from app.share_grants g where g.expires_at < now() - interval '1 hour';
  delete from app.sessions s where s.expires_at < now();
  -- Sends without an account leave nothing behind. Account holders keep their own history.
  delete from app.shares s where s.owner_id is null
    and s.blobs_deleted_at < now() - interval '1 day';
$$;

-- Run at the end of every migration that adds functions: hands them to a role that is itself
-- subject to row-level security, and lets the Worker run only those in api.
create procedure app.secure_functions()
language plpgsql set search_path = '' as $$
declare
  f record;
begin
  execute format('grant sealhand_definer to %I with set true, inherit false', current_user);
  grant create on schema api, app to sealhand_definer;
  for f in
    select p.oid::regprocedure as signature, n.nspname
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('api', 'app') and p.prokind = 'f'
      and p.proowner <> 'sealhand_definer'::regrole
  loop
    execute format('revoke all on function %s from public', f.signature);
    if f.nspname = 'api' then
      execute format('grant execute on function %s to sealhand_api', f.signature);
    end if;
    execute format('alter function %s owner to sealhand_definer', f.signature);
  end loop;
  revoke create on schema api, app from sealhand_definer;
end
$$;
revoke all on procedure app.secure_functions() from public;

call app.secure_functions();
