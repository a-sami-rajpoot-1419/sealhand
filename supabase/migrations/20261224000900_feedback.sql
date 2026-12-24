-- Ends links that are being guessed, tells a sender what became of a link, and lets a reporter share
-- the key of one file, so that a person can check it before its sender is blocked.

-- Lets this migration replace functions that the restricted role owns. secure_functions() at the end
-- takes it back.
do $$
begin
  execute format('grant sealhand_definer to %I with set true, inherit true', current_user);
end
$$;

-- Tables ------------------------------------------------------------------------------------

alter table app.abuse_reports
  -- The file's key, sealed for the operator by the reporter's browser. We cannot open it here.
  add column sealed_key bytea check (octet_length(sealed_key) between 1 and 4096),
  -- Until then the stored copy stays, so that there is something to check.
  add column held_until timestamptz,
  add column reviewed_at timestamptz,
  add check (held_until is null or sealed_key is not null);
create index abuse_reports_held on app.abuse_reports (share_id) where held_until is not null;

alter table app.shares add column sender_blocked_at timestamptz;

-- Which file led to the block, so that someone who objects can name it. No foreign key, because the
-- block outlives the file.
alter table app.blocks add column share_id text check (share_id ~ '^[A-Za-z0-9_-]{22}$');

-- Opening and following a link --------------------------------------------------------------

-- As before, and the 20th wrong password in a row ends the link for good.
create or replace function api.open_share(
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
    if v_failed >= 20 then
      update app.shares s set failed_attempts = v_failed, locked_until = null, state = 'revoked'
      where s.id = p_id;
      return query select 'gone', 0, null::bytea, null::bytea, null::bigint, null::integer;
      return;
    end if;
    -- Every fifth miss locks the link, for one minute at first and then for twice as long.
    update app.shares s set failed_attempts = v_failed,
      locked_until = case when v_failed % 5 = 0
        then now() + interval '1 minute' * power(2, v_failed / 5 - 1) end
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

-- What the sender is told. Only 20 misses in a row reach that count, because a success resets it.
create function app.state_for_sender(s app.shares) returns text
language sql stable set search_path = '' as $$
  select case
    when s.taken_down_at is not null then 'removed'
    when s.state = 'revoked' and s.failed_attempts >= 20 then 'guessed'
    when s.state in ('ready', 'uploading') and s.expires_at <= now() then 'expired'
    else s.state::text end
$$;

-- Like list_shares, which stays as it is: a Worker of the version before does not know "guessed".
create function api.list_sent(p_session bytea, p_before timestamptz, p_limit integer)
returns table (
  id text, state text, sealed_label bytea, size_bytes bigint, opens integer, max_opens integer,
  has_password boolean, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, app.state_for_sender(s), s.sealed_label, s.size_bytes, s.opens, s.max_opens,
    s.password_salt is not null, s.created_at, s.expires_at
  from app.shares s
  where s.owner_id = app.require_session(p_session, 'full') and (p_before is null or s.created_at < p_before)
  order by s.created_at desc
  limit least(greatest(p_limit, 1), 100)
$$;

-- For the page that sent the file, which may belong to nobody's account.
create function api.share_status(p_id text, p_manage_hash bytea)
returns table (state text, opens integer, max_opens integer, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select app.state_for_sender(s), s.opens, s.max_opens, s.expires_at
  from app.shares s where s.id = p_id and s.manage_token_hash = p_manage_hash
$$;

-- Reports -----------------------------------------------------------------------------------

create function app.is_held(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.abuse_reports r
    where r.share_id = p_id and r.held_until > now() and r.reviewed_at is null
      and r.outcome is distinct from 'dismissed')
$$;

-- As before, and takes the file's key when the reporter chose to share it. The stored copy is then
-- kept for up to 7 days, as long as all such copies together stay below 100 MB.
create function api.report_share(
  p_id text, p_link_hash bytea, p_session bytea, p_reporter_hash bytea, p_reason text,
  p_details text, p_contact text, p_sealed_key bytea
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reader uuid := case when p_session is not null then app.require_session(p_session, 'full') end;
  v app.shares;
  v_held bigint;
  v_key bytea;
begin
  select * into v from app.shares s
  where s.id = p_id and (s.link_token_hash = p_link_hash or s.recipient_id = v_reader);
  if not found then
    raise exception 'no such share' using errcode = 'SH404';
  end if;
  if p_sealed_key is not null and v.blobs_deleted_at is null then
    select coalesce(sum(s.size_bytes), 0) into v_held from app.shares s
    where s.id <> p_id and s.blobs_deleted_at is null and app.is_held(s.id);
    if v_held + v.size_bytes <= 100 * 1024 * 1024 then
      v_key := p_sealed_key;
    end if;
  end if;
  insert into app.abuse_reports as r
    (share_id, reporter_hash, reason, details, contact, sealed_key, held_until)
  values (p_id, p_reporter_hash, p_reason, p_details, p_contact, v_key,
    case when v_key is not null then now() + interval '7 days' end)
  on conflict (share_id, reporter_hash) do update
    set sealed_key = excluded.sealed_key, held_until = excluded.held_until
    where r.sealed_key is null and r.outcome is null and excluded.sealed_key is not null;
exception
  when check_violation then
    raise exception 'invalid report' using errcode = 'SH400';
end
$$;

create or replace function api.report_share(
  p_id text, p_link_hash bytea, p_session bytea, p_reporter_hash bytea, p_reason text,
  p_details text, p_contact text
) returns void
language sql security definer set search_path = '' as $$
  select api.report_share(p_id, p_link_hash, p_session, p_reporter_hash, p_reason, p_details,
    p_contact, null)
$$;

-- As before, and leaves copies that wait for a check.
create or replace function api.expired_shares(p_limit integer)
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
      and not app.is_held(s.id)
    order by s.expires_at
    limit least(greatest(p_limit, 1), 100);
end
$$;

-- Moderation --------------------------------------------------------------------------------

-- Stops a file at once. It no longer blocks anyone: that needs a check of the file itself.
create or replace function app.take_down(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.shares s set state = 'revoked', taken_down_at = coalesce(s.taken_down_at, now())
  where s.id = p_id;
  if not found then
    raise exception 'no such share' using errcode = 'SH404';
  end if;
  update app.abuse_reports r set outcome = 'removed', resolved_at = now()
  where r.share_id = p_id and r.outcome is null;
end
$$;

-- Records that a person has opened the file. Its stored copy can go now.
create function app.mark_reviewed(p_id text) returns void
language sql security definer set search_path = '' as $$
  update app.abuse_reports r set reviewed_at = now()
  where r.share_id = p_id and r.sealed_key is not null and r.reviewed_at is null
$$;

-- Blocks whoever sent a file that was checked and taken down, for longer each time. Networks are
-- never blocked for more than a month, because their addresses move on to other people.
create function app.block_sender(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v app.shares;
  v_email bytea;
begin
  select * into v from app.shares s where s.id = p_id for update;
  if not found then
    raise exception 'no such share' using errcode = 'SH404';
  end if;
  if v.taken_down_at is null or not exists (
    select 1 from app.abuse_reports r where r.share_id = p_id and r.reviewed_at is not null
  ) then
    raise exception 'open the file and take it down first' using errcode = 'SH409';
  end if;
  if v.sender_blocked_at is not null then
    return;
  end if;
  update app.shares s set sender_blocked_at = now() where s.id = p_id;
  select p.email_hash into v_email from app.profiles p where p.user_id = v.owner_id;
  insert into app.blocks as b (subject, strikes, blocked_until, share_id)
  select x.subject, 1, now() + interval '7 days', p_id
  from (values (v.sender_hash), (v_email)) x (subject) where x.subject is not null
  on conflict (subject) do update set strikes = b.strikes + 1, share_id = excluded.share_id,
    blocked_until = now() + case when b.strikes >= 2 and b.subject = v_email
      then interval '1 year' else interval '30 days' end;
end
$$;

-- Upkeep ------------------------------------------------------------------------------------

-- As before, and forgets shared keys as soon as they have served their purpose.
create or replace function api.prune() returns void
language sql security definer set search_path = '' as $$
  delete from app.rate_limits r where r.window_start < now() - interval '2 days';
  delete from app.share_grants g where g.expires_at < now() - interval '1 hour';
  delete from app.sessions s where s.expires_at < now();
  -- Sends without an account leave nothing behind. Account holders keep their own history.
  delete from app.shares s where s.owner_id is null
    and s.blobs_deleted_at < now() - interval '1 day';
  update app.abuse_reports r set sealed_key = null, held_until = null
  where r.sealed_key is not null
    and (r.held_until <= now() or r.reviewed_at is not null or r.outcome = 'dismissed');
  -- Reports can name people, so they are not kept longer than needed to handle them.
  delete from app.abuse_reports r where r.created_at < now() - interval '180 days';
  delete from app.blocks b where b.blocked_until < now() - interval '90 days';
$$;

-- Texts that explain the optional key in a report, and that only a checked file leads to a block.
alter table app.legal_documents no force row level security;
insert into app.legal_documents (id, version, sha256, needs_agreement) values
  ('terms', '2026-12-25', 'b90130f92bc81f937eb60ef758fb4b2338b9ba837c7ecf6d4dc8f422f418fb56', true),
  ('acceptable-use', '2026-12-25', '176e945b7130e4cfb339c5dca5d4d47dede2a33a53b835543fd46969a316d00f', true),
  ('privacy', '2026-12-25', '6db9933b4416f461b0a5f48024f53f1e814d52131134ba7464387892ff4a92fc', false),
  ('takedown', '2026-12-25', '39c4ed5182f96c5f3c153ac8181b71cbf434a5d81c9fb07258fcac99cb1b1796', false);
alter table app.legal_documents force row level security;

call app.secure_functions();
