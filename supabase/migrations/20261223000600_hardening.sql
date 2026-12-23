-- Limits on shared resources, abuse reports and takedowns.

-- Lets this migration replace functions that the restricted role owns. secure_functions() at the end
-- takes it back.
do $$
begin
  execute format('grant sealhand_definer to %I with set true, inherit true', current_user);
end
$$;

-- Tables ------------------------------------------------------------------------------------

-- What this opening has downloaded so far, so that one link cannot use up everybody's traffic.
alter table app.share_grants
  add column bytes_served bigint not null default 0 check (bytes_served >= 0);

alter table app.shares add column taken_down_at timestamptz;

create table app.abuse_reports (
  id bigint generated always as identity primary key,
  -- No foreign key: a report must outlive the file it is about.
  share_id text not null check (share_id ~ '^[A-Za-z0-9_-]{22}$'),
  reporter_hash bytea not null check (octet_length(reporter_hash) = 32),
  reason text not null check (reason in ('malware', 'fraud', 'illegal', 'copyright', 'other')),
  details text check (length(details) between 1 and 2000),
  contact text check (length(contact) between 3 and 254),
  created_at timestamptz not null default now(),
  outcome text check (outcome in ('removed', 'dismissed')),
  resolved_at timestamptz,
  check ((outcome is null) = (resolved_at is null)),
  unique (share_id, reporter_hash)
);
create index abuse_reports_created on app.abuse_reports (created_at);

-- A keyed hash of a network or of an account's address. The second kind still applies after someone
-- deletes their account and makes a new one.
create table app.blocks (
  subject bytea primary key check (octet_length(subject) = 32),
  strikes integer not null check (strikes > 0),
  blocked_until timestamptz not null
);

do $$
declare
  t text;
begin
  foreach t in array array['abuse_reports', 'blocks'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format(
      'create policy definer_only on app.%I to sealhand_definer using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on app.%I to sealhand_definer', t);
  end loop;
end
$$;

-- Sending and downloading -------------------------------------------------------------------

-- As before, and refuses blocked senders. Sends without an account share a smaller part of the
-- storage, so filling that part does not stop people who have an account.
create or replace function app.reserve_space(
  p_owner uuid, p_sender_hash bytea, p_size bigint, p_part_count integer
) returns app.plans
language plpgsql security definer set search_path = '' as $$
declare
  v_plan app.plans;
  v_active bigint;
  v_subject bytea := p_sender_hash;
begin
  if p_owner is not null then
    select p.email_hash into v_subject from app.profiles p where p.user_id = p_owner;
  end if;
  if exists (select 1 from app.blocks b where b.subject = v_subject and b.blocked_until > now()) then
    raise exception 'blocked' using errcode = 'SH451';
  end if;

  select pl.* into v_plan from app.plans pl
  where pl.id = case when p_owner is null then 'anonymous'
    else (select p.plan_id from app.profiles p where p.user_id = p_owner) end;
  if not found then
    raise exception 'no plan' using errcode = 'SH403';
  end if;
  if p_size > app.max_ciphertext(v_plan.max_file_bytes) then
    raise exception 'file too large' using errcode = 'SH413';
  end if;
  if p_part_count <> ceil(p_size / (5 * 1024 * 1024)::numeric) then
    raise exception 'bad part count' using errcode = 'SH400';
  end if;

  -- One sender's requests queue here, so parallel ones cannot all pass the same quota check.
  perform pg_advisory_xact_lock(
    hashtextextended(coalesce(p_owner::text, encode(p_sender_hash, 'hex')), 0));
  select coalesce(sum(s.size_bytes), 0) into v_active from app.shares s
  where s.blobs_deleted_at is null
    and case when p_owner is null then s.owner_id is null and s.sender_hash = p_sender_hash
        else s.owner_id = p_owner end;
  if v_active + p_size > app.max_ciphertext(v_plan.max_active_bytes) then
    raise exception 'sender quota' using errcode = 'SH429';
  end if;

  update app.usage u set bytes = u.bytes + p_size
  where u.metric = 'storage' and u.bytes + p_size <= u.max_bytes;
  if not found then
    raise exception 'storage full' using errcode = 'SH507';
  end if;
  -- The update above holds the budget row, so this sum cannot be overtaken by another sender.
  if p_owner is null and p_size + (
    select coalesce(sum(s.size_bytes), 0) from app.shares s
    where s.owner_id is null and s.blobs_deleted_at is null) > 600 * 1024 * 1024 then
    raise exception 'storage full' using errcode = 'SH507';
  end if;
  return v_plan;
end
$$;

-- As before, with two more limits. An opening gets five copies plus 20 MB, so that a bad connection
-- does not lose a file that opens only once. A network gets 500 MB a day.
create function api.use_grant(
  p_id text, p_grant_hash bytea, p_part integer, p_reader_hash bytea
) returns integer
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
  update app.share_grants g set bytes_served = g.bytes_served + v_size
  where g.token_hash = p_grant_hash and g.bytes_served + v_size <= 20 * 1024 * 1024 + 5 * (
    select s.size_bytes from app.shares s where s.id = p_id);
  if not found then
    raise exception 'downloaded too often' using errcode = 'SH420';
  end if;
  if p_reader_hash is not null then
    -- Counted in whole KiB, because hits is an integer.
    insert into app.rate_limits as r (key_hash, action, window_start, hits)
    values (p_reader_hash, 'share.traffic', date_trunc('day', now()), ceil(v_size / 1024.0))
    on conflict (key_hash, action, window_start) do update set hits = r.hits + excluded.hits
      where r.hits + excluded.hits <= 500 * 1024;
    if not found then
      raise exception 'network traffic' using errcode = 'SH420';
    end if;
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

create or replace function api.use_grant(p_id text, p_grant_hash bytea, p_part integer)
returns integer
language sql security definer set search_path = '' as $$
  select api.use_grant(p_id, p_grant_hash, p_part, null)
$$;

-- Whether a stored part still belongs to a file. An upload that finishes after its file was cleaned
-- up would otherwise stay in storage for ever, counted nowhere.
create function api.keeps_parts(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.shares s
    where s.id = p_id and s.blobs_deleted_at is null
      and s.state in ('uploading', 'ready', 'consumed'))
$$;

-- As before, and tells the owner when we removed a file.
create or replace function api.list_shares(p_session bytea, p_before timestamptz, p_limit integer)
returns table (
  id text, state text, sealed_label bytea, size_bytes bigint, opens integer, max_opens integer,
  has_password boolean, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id,
    case when s.taken_down_at is not null then 'removed'
      when s.state in ('ready', 'uploading') and s.expires_at <= now() then 'expired'
      else s.state::text end,
    s.sealed_label, s.size_bytes, s.opens, s.max_opens, s.password_salt is not null,
    s.created_at, s.expires_at
  from app.shares s
  where s.owner_id = app.require_session(p_session, 'full') and (p_before is null or s.created_at < p_before)
  order by s.created_at desc
  limit least(greatest(p_limit, 1), 100)
$$;

-- Reports -----------------------------------------------------------------------------------

-- Only someone who holds the link, or whose inbox the file is in, can report it. Repeating a report
-- changes nothing.
create function api.report_share(
  p_id text, p_link_hash bytea, p_session bytea, p_reporter_hash bytea, p_reason text,
  p_details text, p_contact text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reader uuid := case when p_session is not null then app.require_session(p_session, 'full') end;
begin
  if not exists (
    select 1 from app.shares s
    where s.id = p_id and (s.link_token_hash = p_link_hash or s.recipient_id = v_reader)
  ) then
    raise exception 'no such share' using errcode = 'SH404';
  end if;
  insert into app.abuse_reports (share_id, reporter_hash, reason, details, contact)
  values (p_id, p_reporter_hash, p_reason, p_details, p_contact)
  on conflict (share_id, reporter_hash) do nothing;
exception
  when check_violation then
    raise exception 'invalid report' using errcode = 'SH400';
end
$$;

-- Moderation --------------------------------------------------------------------------------

-- These live in app, so the Worker cannot run them. An operator does, with scripts/moderate.ts.

-- Stops a file at once and blocks whoever sent it, for longer each time. Networks are never blocked
-- for more than a month, because their addresses move on to other people.
create function app.take_down(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v app.shares;
  v_email bytea;
begin
  select * into v from app.shares s where s.id = p_id for update;
  if not found then
    raise exception 'no such share' using errcode = 'SH404';
  end if;
  update app.abuse_reports r set outcome = 'removed', resolved_at = now()
  where r.share_id = p_id and r.outcome is null;
  if v.taken_down_at is not null then
    return;
  end if;
  update app.shares s set state = 'revoked', taken_down_at = now() where s.id = p_id;
  select p.email_hash into v_email from app.profiles p where p.user_id = v.owner_id;
  insert into app.blocks as b (subject, strikes, blocked_until)
  select x.subject, 1, now() + interval '7 days'
  from (values (v.sender_hash), (v_email)) x (subject) where x.subject is not null
  on conflict (subject) do update set strikes = b.strikes + 1,
    blocked_until = now() + case when b.strikes >= 2 and b.subject = v_email
      then interval '1 year' else interval '30 days' end;
end
$$;

create function app.dismiss_reports(p_id text) returns integer
language sql security definer set search_path = '' as $$
  with done as (
    update app.abuse_reports r set outcome = 'dismissed', resolved_at = now()
    where r.share_id = p_id and r.outcome is null returning 1)
  select count(*)::integer from done
$$;

-- Upkeep ------------------------------------------------------------------------------------

create or replace function api.prune() returns void
language sql security definer set search_path = '' as $$
  delete from app.rate_limits r where r.window_start < now() - interval '2 days';
  delete from app.share_grants g where g.expires_at < now() - interval '1 hour';
  delete from app.sessions s where s.expires_at < now();
  -- Sends without an account leave nothing behind. Account holders keep their own history.
  delete from app.shares s where s.owner_id is null
    and s.blobs_deleted_at < now() - interval '1 day';
  -- Reports can name people, so they are not kept longer than needed to handle them.
  delete from app.abuse_reports r where r.created_at < now() - interval '180 days';
  delete from app.blocks b where b.blocked_until < now() - interval '90 days';
$$;

call app.secure_functions();

-- Asking for a code makes Supabase Auth remember the address. This forgets the ones that never
-- became accounts. It is the only function that runs with the migration role's rights, because the
-- restricted role cannot reach Supabase's tables, so it lives apart and takes no input.
create schema upkeep;
revoke all on schema upkeep from public;
grant usage on schema upkeep to sealhand_api;

create function upkeep.forget_unfinished_sign_ups() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users u where u.id in (
    select w.id from auth.users w
    where greatest(w.created_at, w.updated_at) < now() - interval '1 day'
      and not exists (select 1 from app.profiles p where p.user_id = w.id)
      and not exists (
        select 1 from app.sessions s where s.user_id = w.id and s.expires_at > now())
    limit 500)
$$;
revoke all on function upkeep.forget_unfinished_sign_ups() from public;
grant execute on function upkeep.forget_unfinished_sign_ups() to sealhand_api;
