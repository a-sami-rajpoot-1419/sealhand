-- Names, second sign-in step, idle sign-out, a new email address, an overview, inbox history, and
-- reviewing a report through a link that works once.

-- Lets this migration replace functions that the restricted role owns. secure_functions() at the end
-- takes it back.
do $$
begin
  execute format('grant sealhand_definer to %I with set true, inherit true', current_user);
end
$$;

-- Tables ------------------------------------------------------------------------------------

-- Name and country, sealed by the browser with the vault key. We cannot read them.
alter table app.profiles
  add column sealed_profile bytea check (octet_length(sealed_profile) between 29 and 2048);

-- Moved on only by something a person did, never by a page that refreshes itself.
alter table app.sessions add column last_active_at timestamptz not null default now();

alter table app.shares
  add column last_opened_at timestamptz,
  -- Tells apart an inbox item its owner deleted from one its sender took back.
  add column deleted_by_recipient_at timestamptz;

-- What a signed-in person sent to someone's inbox. Sealed by their browser and not tied to the file,
-- so that the server never learns who knows whom.
create table app.sent_notes (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  user_id uuid not null references app.profiles (user_id) on delete cascade,
  sealed bytea not null check (octet_length(sealed) between 29 and 2048),
  created_at timestamptz not null default now()
);
create index sent_notes_user on app.sent_notes (user_id, created_at desc);

-- One-time codes for someone who lost their authenticator. Keyed hashes, so a copy of this table
-- does not contain the codes.
create table app.backup_codes (
  user_id uuid not null references app.profiles (user_id) on delete cascade,
  code_hash bytea not null check (octet_length(code_hash) = 32),
  used_at timestamptz,
  primary key (user_id, code_hash)
);

-- Lets the operator handle one report from the link in its email. A link starts one review, and
-- only the browser that started it can go on with it.
create table app.review_links (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  -- No foreign key: a report can outlive the file it is about.
  share_id text not null check (share_id ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at timestamptz,
  renewed_at timestamptz,
  session_hash bytea unique check (octet_length(session_hash) = 32),
  session_until timestamptz,
  -- The file can be fetched once. This leaves time to repeat a part that did not arrive.
  fetch_until timestamptz,
  check ((session_hash is null) or (used_at is not null and session_until is not null))
);
create index review_links_share on app.review_links (share_id);

do $$
declare
  t text;
begin
  foreach t in array array['sent_notes', 'backup_codes', 'review_links'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format(
      'create policy definer_only on app.%I to sealhand_definer using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on app.%I to sealhand_definer', t);
  end loop;
end
$$;

create function app.note_opening() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.last_opened_at := now();
  return new;
end
$$;
create trigger shares_opened before update of opens on app.shares
  for each row when (new.opens > old.opens) execute function app.note_opening();

-- Items their owner deleted before there was a history stay out of it.
set role sealhand_definer;
update app.shares s set recipient_id = null where s.recipient_id is not null and s.state = 'revoked';
reset role;

-- Sessions ----------------------------------------------------------------------------------

-- The page signs people out after 15 minutes without activity. It reports activity once a minute, so
-- the server waits a little longer before it does the same on its own.
create function app.idle_limit() returns interval
language sql immutable set search_path = '' as $$ select interval '17 minutes' $$;

-- As before, and refuses a session that nobody has used for a while.
create or replace function app.require_session(p_session bytea, p_level app.session_level) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  select s.user_id into v_user from app.sessions s
  where s.token_hash = p_session and s.expires_at > now() and s.level >= p_level
    and (s.level = 'verified' or s.last_active_at > now() - app.idle_limit());
  if not found then
    raise exception 'no session' using errcode = 'SH401';
  end if;
  return v_user;
end
$$;

create function api.touch_session(p_session bytea) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_session(p_session, 'full');
  update app.sessions s set last_active_at = now() where s.token_hash = p_session;
end
$$;

-- Accounts ----------------------------------------------------------------------------------

create function api.get_profile(p_session bytea) returns bytea
language sql stable security definer set search_path = '' as $$
  select p.sealed_profile from app.profiles p
  where p.user_id = app.require_session(p_session, 'full')
$$;

create function api.save_profile(p_session bytea, p_sealed bytea) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.profiles p set sealed_profile = p_sealed
  where p.user_id = app.require_session(p_session, 'full');
exception
  when check_violation then
    raise exception 'invalid profile' using errcode = 'SH400';
end
$$;

create function api.user_has_account(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.profiles p where p.user_id = p_user)
$$;

-- Returns the hash it replaces, so that the Worker can undo this when Supabase Auth refuses the new
-- address. A block follows the account to its new address and also stays on the old one.
create function api.change_email(p_session bytea, p_email_hash bytea) returns bytea
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_session(p_session, 'full');
  v_old bytea;
begin
  select p.email_hash into v_old from app.profiles p where p.user_id = v_user for update;
  update app.profiles p set email_hash = p_email_hash where p.user_id = v_user;
  insert into app.blocks as b (subject, strikes, blocked_until, share_id)
  select p_email_hash, o.strikes, o.blocked_until, o.share_id from app.blocks o
  where o.subject = v_old and v_old <> p_email_hash
  on conflict (subject) do update set strikes = greatest(b.strikes, excluded.strikes),
    blocked_until = greatest(b.blocked_until, excluded.blocked_until);
  delete from app.sessions s where s.user_id = v_user and s.token_hash <> p_session;
  return v_old;
exception
  when unique_violation then
    raise exception 'address in use' using errcode = 'SH409';
end
$$;

-- Replaces all codes with the given ones: 32-byte hashes, one after another. Empty removes them.
create function api.set_backup_codes(p_user uuid, p_hashes bytea) returns void
language sql security definer set search_path = '' as $$
  delete from app.backup_codes c where c.user_id = p_user;
  insert into app.backup_codes (user_id, code_hash)
  select p_user, substring(p_hashes from i * 32 + 1 for 32)
  from generate_series(0, octet_length(p_hashes) / 32 - 1) i
$$;

-- True at most once for each code, also when two requests arrive together.
create function api.use_backup_code(p_user uuid, p_hash bytea) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update app.backup_codes c set used_at = now()
  where c.user_id = p_user and c.code_hash = p_hash and c.used_at is null;
  return found;
end
$$;

create function api.backup_codes_left(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from app.backup_codes c where c.user_id = p_user and c.used_at is null
$$;

create function api.get_overview(p_session bytea)
returns table (
  active_links integer, opened_this_week integer, inbox_waiting integer, used_bytes bigint,
  max_bytes bigint, has_inbox boolean)
language sql stable security definer set search_path = '' as $$
  with me as materialized (select app.require_session(p_session, 'full') as id)
  select
    (select count(*)::integer from app.shares s
      where s.owner_id = me.id and s.state = 'ready' and s.expires_at > now()),
    (select count(*)::integer from app.shares s
      where s.owner_id = me.id and s.last_opened_at > now() - interval '7 days'),
    (select count(*)::integer from app.shares s
      where s.recipient_id = me.id and s.state = 'ready' and s.expires_at > now() and s.opens = 0),
    (select coalesce(sum(s.size_bytes), 0)::bigint from app.shares s
      where s.owner_id = me.id and s.blobs_deleted_at is null),
    (select pl.max_active_bytes from app.plans pl join app.profiles p on p.plan_id = pl.id
      where p.user_id = me.id),
    exists (select 1 from app.inboxes i where i.user_id = me.id)
  from me
$$;

-- Inbox -------------------------------------------------------------------------------------

-- Everything that arrived in the last 180 days, also after the file itself is gone. What a sender
-- took back before it was opened is left out, because it was meant to disappear.
create function api.list_received(p_session bytea, p_before timestamptz, p_limit integer)
returns table (
  id text, state text, sealed_identity bytea, sealed_metadata bytea, size_bytes bigint,
  opens integer, opened_at timestamptz, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id,
    case when s.taken_down_at is not null then 'removed'
      when s.deleted_by_recipient_at is not null then 'deleted'
      when s.state = 'revoked' then 'taken_back'
      when s.state = 'expired' or s.expires_at <= now() then 'expired'
      else 'ready' end,
    s.sealed_identity, s.sealed_metadata, s.size_bytes, s.opens, s.last_opened_at, s.created_at,
    s.expires_at
  from app.shares s
  where s.recipient_id = app.require_session(p_session, 'full')
    and s.sealed_metadata is not null
    and s.created_at > now() - interval '180 days'
    and not (s.state = 'revoked' and s.opens = 0 and s.deleted_by_recipient_at is null
      and s.taken_down_at is null)
    and (p_before is null or s.created_at < p_before)
  order by s.created_at desc
  limit least(greatest(p_limit, 1), 100)
$$;

-- As before, and keeps a line in the history.
create or replace function api.remove_inbox_item(p_session bytea, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.shares s set state = 'revoked',
    deleted_by_recipient_at = case when s.state = 'ready' then now() else s.deleted_by_recipient_at end
  where s.id = p_id and s.recipient_id = app.require_session(p_session, 'full')
    and s.state in ('ready', 'revoked');
  if not found then
    raise exception 'no such item' using errcode = 'SH404';
  end if;
end
$$;

-- Takes something that has ended out of the history as well.
create function api.forget_inbox_item(p_session bytea, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.shares s set recipient_id = null
  where s.id = p_id and s.recipient_id = app.require_session(p_session, 'full')
    and (s.state <> 'ready' or s.expires_at <= now());
  if not found then
    raise exception 'no such item' using errcode = 'SH404';
  end if;
end
$$;

create function api.add_sent_note(p_session bytea, p_id text, p_sealed bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_session(p_session, 'full');
begin
  insert into app.sent_notes (id, user_id, sealed) values (p_id, v_user, p_sealed)
  on conflict (id) do nothing;
  -- Enough for a history, and too little to be used as storage.
  delete from app.sent_notes n where n.user_id = v_user and n.id in (
    select o.id from app.sent_notes o where o.user_id = v_user
    order by o.created_at desc offset 500);
exception
  when check_violation then
    raise exception 'invalid note' using errcode = 'SH400';
end
$$;

create function api.list_sent_notes(p_session bytea, p_before timestamptz, p_limit integer)
returns table (id text, sealed bytea, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.sealed, n.created_at from app.sent_notes n
  where n.user_id = app.require_session(p_session, 'full')
    and (p_before is null or n.created_at < p_before)
  order by n.created_at desc
  limit least(greatest(p_limit, 1), 100)
$$;

create function api.remove_sent_note(p_session bytea, p_id text) returns void
language sql security definer set search_path = '' as $$
  delete from app.sent_notes n
  where n.id = p_id and n.user_id = app.require_session(p_session, 'full')
$$;

-- Reports -----------------------------------------------------------------------------------

-- Like report_share, and says whether there is something new to tell the operator.
create function api.file_report(
  p_id text, p_link_hash bytea, p_session bytea, p_reporter_hash bytea, p_reason text,
  p_details text, p_contact text, p_sealed_key bytea
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_before record;
  v_after record;
begin
  select count(*) as reports, count(r.sealed_key) as keys into v_before
  from app.abuse_reports r where r.share_id = p_id and r.reporter_hash = p_reporter_hash;
  perform api.report_share(p_id, p_link_hash, p_session, p_reporter_hash, p_reason, p_details,
    p_contact, p_sealed_key);
  select count(*) as reports, count(r.sealed_key) as keys into v_after
  from app.abuse_reports r where r.share_id = p_id and r.reporter_hash = p_reporter_hash;
  return v_after is distinct from v_before;
end
$$;

create function app.can_review(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.abuse_reports r join app.shares s on s.id = r.share_id
    where r.share_id = p_id and r.sealed_key is not null and s.blobs_deleted_at is null
      and app.is_held(p_id))
$$;

-- Prepares a link for the email about a report, and returns what that email says about the file.
create function api.add_review_link(p_id text, p_token_hash bytea)
returns table (size_bytes bigint, sent_at timestamptz, opens integer, state text, can_open boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not exists (select 1 from app.abuse_reports r where r.share_id = p_id and r.outcome is null) then
    raise exception 'no open report' using errcode = 'SH404';
  end if;
  insert into app.review_links (token_hash, share_id) values (p_token_hash, p_id);
  return query select s.size_bytes, s.created_at, s.opens, app.state_for_sender(s), app.can_review(p_id)
    from app.shares s where s.id = p_id;
end
$$;

-- Uses the link up. Whoever holds the new session, and nobody else, can go on for an hour.
create function api.start_review(p_token_hash bytea, p_session_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_share text;
begin
  update app.review_links l set used_at = now(), session_hash = p_session_hash,
    session_until = now() + interval '1 hour'
  where l.token_hash = p_token_hash and l.used_at is null and l.expires_at > now()
    and exists (select 1 from app.abuse_reports r where r.share_id = l.share_id and r.outcome is null)
  returning l.share_id into v_share;
  if not found then
    raise exception 'link used' using errcode = 'SH410';
  end if;
  return v_share;
end
$$;

create function app.require_review(p_session_hash bytea) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_share text;
begin
  select l.share_id into v_share from app.review_links l
  where l.session_hash = p_session_hash and l.session_until > now();
  if not found then
    raise exception 'no review' using errcode = 'SH401';
  end if;
  return v_share;
end
$$;

create function api.get_review(p_session_hash bytea)
returns table (
  share_id text, state text, size_bytes bigint, part_count integer, opens integer,
  sent_at timestamptz, sealed_metadata bytea, can_open boolean, checked boolean,
  earlier_blocks integer, session_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select v.id, case when s.id is null then 'gone' else app.state_for_sender(s) end, s.size_bytes,
    s.part_count, s.opens, s.created_at, s.sealed_metadata, app.can_review(v.id),
    exists (select 1 from app.abuse_reports r where r.share_id = v.id and r.reviewed_at is not null),
    coalesce((select max(b.strikes) from app.blocks b where b.subject = s.sender_hash
      or b.subject = (select p.email_hash from app.profiles p where p.user_id = s.owner_id)), 0),
    (select l.session_until from app.review_links l where l.session_hash = p_session_hash)
  from (select app.require_review(p_session_hash) as id) v
  left join app.shares s on s.id = v.id
$$;

create function api.get_review_reports(p_session_hash bytea)
returns table (
  reason text, details text, contact text, created_at timestamptz, sealed_key bytea)
language sql stable security definer set search_path = '' as $$
  select r.reason, r.details, r.contact, r.created_at, r.sealed_key from app.abuse_reports r
  where r.share_id = app.require_review(p_session_hash) and r.outcome is null
  order by r.created_at limit 50
$$;

-- Hands out the held copy, also when the link to it was already used up. All parts must be fetched
-- within half an hour, and then never again.
create function api.review_part(p_session_hash bytea, p_part integer)
returns table (share_id text, size_bytes integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_share text := app.require_review(p_session_hash);
  v_size integer;
begin
  if not app.can_review(v_share) then
    raise exception 'no copy' using errcode = 'SH410';
  end if;
  select p.size_bytes into v_size from app.share_parts p
  where p.share_id = v_share and p.part_number = p_part;
  if not found then
    raise exception 'no such part' using errcode = 'SH404';
  end if;
  update app.review_links l set fetch_until = coalesce(l.fetch_until, now() + interval '30 minutes')
  where l.session_hash = p_session_hash and coalesce(l.fetch_until, 'infinity') > now();
  if not found then
    raise exception 'already fetched' using errcode = 'SH410';
  end if;
  insert into app.usage as u (metric, period, bytes, max_bytes)
  values ('egress', date_trunc('month', now() at time zone 'utc')::date, v_size,
    4500::bigint * 1024 * 1024)
  on conflict (metric, period) do update set bytes = u.bytes + excluded.bytes
    where u.bytes + excluded.bytes <= u.max_bytes;
  if not found then
    raise exception 'traffic budget spent' using errcode = 'SH507';
  end if;
  return query select v_share, v_size;
end
$$;

-- Records that the file was opened, after which its stored copy goes.
create function api.finish_reading(p_session_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_share text := app.require_review(p_session_hash);
begin
  if not exists (select 1 from app.review_links l
    where l.session_hash = p_session_hash and l.fetch_until is not null) then
    raise exception 'not fetched' using errcode = 'SH409';
  end if;
  perform app.mark_reviewed(v_share);
end
$$;

-- Closes the reports about this file and every link to them. Only this one file can be reached.
create function api.decide_review(p_session_hash bytea, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_share text := app.require_review(p_session_hash);
begin
  case p_action
    when 'dismiss' then
      perform app.dismiss_reports(v_share);
    when 'remove' then
      perform app.take_down(v_share);
    when 'remove_and_block' then
      perform app.take_down(v_share);
      perform app.block_sender(v_share);
    else
      raise exception 'no such action' using errcode = 'SH400';
  end case;
  update app.review_links l set used_at = coalesce(l.used_at, now()), session_hash = null,
    renewed_at = coalesce(l.renewed_at, now())
  where l.share_id = v_share;
end
$$;

-- For a review that ran out before it was decided. Says which file a new link is for. It goes to the operator's own address,
-- never to whoever asks, and each link can be renewed once.
create function api.renew_review(p_token_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_share text;
begin
  update app.review_links l set renewed_at = now()
  where l.token_hash = p_token_hash and l.renewed_at is null
    and (l.used_at is not null or l.expires_at <= now())
    and exists (select 1 from app.abuse_reports r where r.share_id = l.share_id and r.outcome is null)
  returning l.share_id into v_share;
  return v_share;
end
$$;

-- As before, and never blocks the blank that prune() leaves in place of an old network code.
create or replace function app.block_sender(p_id text) returns void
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
  from (values (v.sender_hash), (v_email)) x (subject)
  where x.subject is not null and x.subject <> app.blank_hash()
  on conflict (subject) do update set strikes = b.strikes + 1, share_id = excluded.share_id,
    blocked_until = now() + case when b.strikes >= 2 and b.subject = v_email
      then interval '1 year' else interval '30 days' end;
end
$$;

create function app.blank_hash() returns bytea
language sql immutable set search_path = '' as $$
  select decode(repeat('00', 32), 'hex')
$$;

-- Upkeep ------------------------------------------------------------------------------------

-- As before, and keeps the history of an inbox for 180 days, without the sender's network code.
create or replace function api.prune() returns void
language sql security definer set search_path = '' as $$
  delete from app.rate_limits r where r.window_start < now() - interval '2 days';
  delete from app.share_grants g where g.expires_at < now() - interval '1 hour';
  delete from app.sessions s where s.expires_at < now()
    or (s.level = 'full' and s.last_active_at < now() - app.idle_limit());
  delete from app.shares s where s.owner_id is null and s.blobs_deleted_at < now() - interval '1 day'
    and (s.recipient_id is null or s.created_at < now() - interval '180 days'
      or (s.state = 'revoked' and s.opens = 0 and s.deleted_by_recipient_at is null));
  -- A code made from a network address is only needed for limits, and for a report that is not
  -- finished yet.
  update app.shares s set sender_hash = app.blank_hash()
  where s.blobs_deleted_at < now() - interval '2 days' and s.sender_hash <> app.blank_hash()
    and not exists (select 1 from app.abuse_reports r where r.share_id = s.id
      and (r.outcome is null or r.resolved_at > now() - interval '7 days'));
  update app.abuse_reports r set sealed_key = null, held_until = null
  where r.sealed_key is not null
    and (r.held_until <= now() or r.reviewed_at is not null or r.outcome = 'dismissed');
  -- Reports can name people, so they are not kept longer than needed to handle them.
  delete from app.abuse_reports r where r.created_at < now() - interval '180 days';
  delete from app.review_links l where l.expires_at < now() - interval '30 days'
    or not exists (select 1 from app.abuse_reports r where r.share_id = l.share_id);
  delete from app.sent_notes n where n.created_at < now() - interval '180 days';
  delete from app.blocks b where b.blocked_until < now() - interval '90 days';
$$;

-- Texts that name what is new here: names, activity, history, authenticator apps and report emails.
alter table app.legal_documents no force row level security;
insert into app.legal_documents (id, version, sha256, needs_agreement) values
  ('privacy', '2026-12-26', 'afb03ac32796956710e50b5e34f1c1ffb0a01269aaf00c26047cd17e05e9499d', false),
  ('cookies', '2026-12-26', '4991cc2ed2ebbb2117d6beb29dab3f63c7f717fedc672bc2c1a57e19855f7822', false),
  ('takedown', '2026-12-26', '6f5feff8c73c962b1f3f28ff2e6d3b5ea4856aec01d20b37b9f257e6b05a4002', false),
  ('subprocessors', '2026-12-26', '3c65a9ff0ce0fcfbaacf86e12a76091ae4f0fb71635f248ba8c929ac156f2a00', false);
alter table app.legal_documents force row level security;

call app.secure_functions();
