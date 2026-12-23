-- Secure inboxes, receipts and confirmed payees.

-- Tables ------------------------------------------------------------------------------------

-- The public address of a person's inbox. Making a new link replaces the id, and the old one stops.
create table app.inboxes (
  user_id uuid primary key references app.profiles (user_id) on delete cascade,
  id text not null unique check (id ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);

-- Set on files sent to an inbox. Those are opened by the owner's session, never by a link.
alter table app.shares
  add column recipient_id uuid references app.profiles (user_id) on delete set null,
  -- Checks receipts for this file. Made in the sender's browser from the file's own key.
  add column receipt_public_key bytea check (octet_length(receipt_public_key) = 32),
  alter column link_token_hash drop not null,
  alter column access_token_hash drop not null,
  -- An inbox item is sealed with a public key, which takes more room than a link's.
  drop constraint shares_sealed_identity_check,
  add constraint shares_sealed_identity_check check (
    octet_length(sealed_identity) between 30 and
      case when link_token_hash is null then 8192 else 512 end),
  add constraint shares_link_check check (
    (link_token_hash is null) = (access_token_hash is null)
    and (link_token_hash is null or recipient_id is null));
create index shares_recipient on app.shares (recipient_id, created_at desc)
  where recipient_id is not null;

-- The public log. It holds only hashes, so it can outlive the files and accounts it came from.
create table app.receipt_log (
  seq bigint primary key check (seq > 0),
  entry bytea not null check (octet_length(entry) = 32),
  -- sha256(previous head || entry). The first one follows 32 zero bytes.
  head bytea not null check (octet_length(head) = 32),
  recorded_at timestamptz not null
);

create table app.receipt_checkpoints (
  seq bigint primary key references app.receipt_log (seq),
  created_at timestamptz not null default now()
);

create table app.receipts (
  -- The opening it belongs to. One opening gives at most one receipt.
  grant_hash bytea primary key check (octet_length(grant_hash) = 32),
  share_id text not null references app.shares (id) on delete cascade,
  seq bigint not null unique references app.receipt_log (seq),
  payload bytea not null check (octet_length(payload) between 1 and 1024),
  signature bytea not null check (octet_length(signature) = 64)
);
create index receipts_share on app.receipts (share_id);

-- Payment details a person confirmed. Sealed by their browser, so we cannot read them.
create table app.payees (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  user_id uuid not null references app.profiles (user_id) on delete cascade,
  sealed bytea not null check (octet_length(sealed) between 29 and 2048),
  created_at timestamptz not null default now()
);
create index payees_user on app.payees (user_id, created_at desc);

do $$
declare
  t text;
begin
  foreach t in array array['inboxes', 'receipt_log', 'receipt_checkpoints', 'receipts', 'payees'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format(
      'create policy definer_only on app.%I to sealhand_definer using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on app.%I to sealhand_definer', t);
  end loop;
end
$$;
-- Our own functions can add to the log but never change it.
revoke update, delete on app.receipt_log, app.receipt_checkpoints from sealhand_definer;

-- Sending -----------------------------------------------------------------------------------

-- Checks a new file against its plan and the shared storage budget, then reserves its space.
create function app.reserve_space(
  p_owner uuid, p_sender_hash bytea, p_size bigint, p_part_count integer
) returns app.plans
language plpgsql security definer set search_path = '' as $$
declare
  v_plan app.plans;
  v_active bigint;
begin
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
  return v_plan;
end
$$;

-- As before, with the receipt key. The old signature stays until no running version calls it.
create function api.create_share(
  p_id text, p_session bytea, p_sender_hash bytea, p_manage_hash bytea, p_link_hash bytea,
  p_access_hash bytea, p_password_salt bytea, p_sealed_identity bytea, p_sealed_label bytea,
  p_size bigint, p_part_count integer, p_max_opens integer, p_age_seconds integer,
  p_receipt_key bytea
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := case when p_session is not null then app.require_session(p_session, 'full') end;
  v_plan app.plans;
  v_expires timestamptz := now() + make_interval(secs => p_age_seconds);
begin
  if p_link_hash is null or p_access_hash is null then
    raise exception 'no link' using errcode = 'SH400';
  end if;
  v_plan := app.reserve_space(v_owner, p_sender_hash, p_size, p_part_count);
  if p_age_seconds is null or p_age_seconds not between 300 and v_plan.max_age_seconds then
    raise exception 'bad lifetime' using errcode = 'SH400';
  end if;
  insert into app.shares (
    id, owner_id, sender_hash, manage_token_hash, link_token_hash, access_token_hash,
    password_salt, sealed_identity, sealed_label, size_bytes, part_count, max_opens,
    upload_deadline, expires_at, receipt_public_key)
  values (
    p_id, v_owner, p_sender_hash, p_manage_hash, p_link_hash, p_access_hash, p_password_salt,
    p_sealed_identity, p_sealed_label, p_size, p_part_count, p_max_opens,
    least(v_expires, now() + interval '1 hour'), v_expires, p_receipt_key);
  return v_expires;
exception
  when unique_violation then
    raise exception 'share exists' using errcode = 'SH409';
  when check_violation then
    raise exception 'invalid share' using errcode = 'SH400';
end
$$;

-- Lets this migration replace functions that the restricted role owns. secure_functions() at the end
-- takes it back.
do $$
begin
  execute format('grant sealhand_definer to %I with set true, inherit true', current_user);
end
$$;

-- Same behaviour for the old signature, without a second copy of the rules.
create or replace function api.create_share(
  p_id text, p_session bytea, p_sender_hash bytea, p_manage_hash bytea, p_link_hash bytea,
  p_access_hash bytea, p_password_salt bytea, p_sealed_identity bytea, p_sealed_label bytea,
  p_size bigint, p_part_count integer, p_max_opens integer, p_age_seconds integer
) returns timestamptz
language sql security definer set search_path = '' as $$
  select api.create_share(p_id, p_session, p_sender_hash, p_manage_hash, p_link_hash, p_access_hash,
    p_password_salt, p_sealed_identity, p_sealed_label, p_size, p_part_count, p_max_opens,
    p_age_seconds, null::bytea)
$$;

-- Whether opening this link sends the sender a receipt, so the opener can be told first.
create function api.wants_receipt(p_id text, p_link_hash bytea) returns boolean
language sql stable security definer set search_path = '' as $$
  select s.receipt_public_key is not null from app.shares s
  where s.id = p_id and s.link_token_hash = p_link_hash
$$;

-- However an account is deleted, its links and its inbox stop at once.
create or replace function app.revoke_shares_of_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update app.shares s set state = 'revoked', sealed_label = null
  where (s.owner_id = old.user_id or s.recipient_id = old.user_id) and s.blobs_deleted_at is null;
  return old;
end
$$;

-- Inboxes -----------------------------------------------------------------------------------

create function api.get_inbox(p_session bytea) returns text
language sql stable security definer set search_path = '' as $$
  select (select i.id from app.inboxes i where i.user_id = v.id)
  from (select app.require_session(p_session, 'full') as id) v
$$;

create function api.set_inbox(p_session bytea, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.inboxes (user_id, id) values (app.require_session(p_session, 'full'), p_id)
  on conflict (user_id) do update set id = excluded.id, created_at = now();
exception
  when unique_violation then
    raise exception 'inbox exists' using errcode = 'SH409';
end
$$;

create function api.remove_inbox(p_session bytea) returns void
language sql security definer set search_path = '' as $$
  delete from app.inboxes i where i.user_id = app.require_session(p_session, 'full')
$$;

-- The key that files for this inbox are encrypted to. Empty when there is no such inbox.
create function api.find_inbox(p_id text) returns text
language sql stable security definer set search_path = '' as $$
  select v.recipient from app.inboxes i join app.vault_keys v using (user_id) where i.id = p_id
$$;

-- Always sent without an account, so the recipient's list never tells us who knows whom.
create function api.create_inbox_item(
  p_id text, p_inbox text, p_sender_hash bytea, p_manage_hash bytea, p_sealed_identity bytea,
  p_size bigint, p_part_count integer
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_recipient uuid;
  v_plan app.plans;
  v_items bigint;
  v_bytes bigint;
  v_expires timestamptz;
begin
  -- The lock makes senders to one inbox take turns, so together they cannot pass its limits.
  select i.user_id into v_recipient from app.inboxes i where i.id = p_inbox for update;
  if not found then
    raise exception 'no such inbox' using errcode = 'SH404';
  end if;
  select pl.* into v_plan
  from app.plans pl join app.profiles p on p.plan_id = pl.id where p.user_id = v_recipient;
  select count(*), coalesce(sum(s.size_bytes), 0) into v_items, v_bytes from app.shares s
  where s.recipient_id = v_recipient and s.blobs_deleted_at is null;
  if v_items >= 200 or v_bytes + p_size > app.max_ciphertext(v_plan.max_active_bytes) then
    raise exception 'inbox full' using errcode = 'SH430';
  end if;
  perform app.reserve_space(null, p_sender_hash, p_size, p_part_count);
  v_expires := now() + make_interval(secs => v_plan.max_age_seconds);
  insert into app.shares (
    id, recipient_id, sender_hash, manage_token_hash, sealed_identity, size_bytes, part_count,
    upload_deadline, expires_at)
  values (
    p_id, v_recipient, p_sender_hash, p_manage_hash, p_sealed_identity, p_size, p_part_count,
    now() + interval '1 hour', v_expires);
  return v_expires;
exception
  when unique_violation then
    raise exception 'share exists' using errcode = 'SH409';
  when check_violation then
    raise exception 'invalid share' using errcode = 'SH400';
end
$$;

create function api.list_inbox(p_session bytea, p_before timestamptz, p_limit integer)
returns table (
  id text, sealed_identity bytea, sealed_metadata bytea, size_bytes bigint, opens integer,
  created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.sealed_identity, s.sealed_metadata, s.size_bytes, s.opens, s.created_at,
    s.expires_at
  from app.shares s
  where s.recipient_id = app.require_session(p_session, 'full')
    and s.state = 'ready' and s.expires_at > now()
    and (p_before is null or s.created_at < p_before)
  order by s.created_at desc
  limit least(greatest(p_limit, 1), 100)
$$;

create function api.open_inbox_item(p_session bytea, p_id text, p_grant_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.shares s set opens = s.opens + 1
  where s.id = p_id and s.recipient_id = app.require_session(p_session, 'full')
    and s.state = 'ready' and s.expires_at > now();
  if not found then
    raise exception 'no such item' using errcode = 'SH404';
  end if;
  insert into app.share_grants (token_hash, share_id, expires_at)
  values (p_grant_hash, p_id, now() + interval '30 minutes');
end
$$;

create function api.remove_inbox_item(p_session bytea, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.shares s set state = 'revoked'
  where s.id = p_id and s.recipient_id = app.require_session(p_session, 'full')
    and s.state in ('ready', 'revoked');
  if not found then
    raise exception 'no such item' using errcode = 'SH404';
  end if;
end
$$;

-- Receipts ----------------------------------------------------------------------------------

-- The key a receipt for this opening must be signed with.
create function api.receipt_key(p_id text, p_grant_hash bytea) returns bytea
language sql stable security definer set search_path = '' as $$
  select s.receipt_public_key from app.shares s join app.share_grants g on g.share_id = s.id
  where s.id = p_id and g.token_hash = p_grant_hash and g.expires_at > now()
$$;

-- Adds a receipt to the log. Repeating the call after a lost reply changes nothing. The caller has
-- checked the signature, and the sender's browser checks it again.
create function api.record_receipt(
  p_id text, p_grant_hash bytea, p_payload bytea, p_signature bytea
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_at timestamptz;
  v_seq bigint;
  v_head bytea;
  v_entry bytea;
begin
  if api.receipt_key(p_id, p_grant_hash) is null then
    raise exception 'no grant' using errcode = 'SH404';
  end if;
  -- Entries are added one at a time, because each covers the one before.
  perform pg_advisory_xact_lock(hashtextextended('receipt_log', 0));
  if exists (select 1 from app.receipts r where r.grant_hash = p_grant_hash) then
    return;
  end if;
  select l.seq, l.head into v_seq, v_head from app.receipt_log l order by l.seq desc limit 1;
  v_seq := coalesce(v_seq, 0) + 1;
  v_head := coalesce(v_head, decode(repeat('00', 32), 'hex'));
  v_at := date_trunc('milliseconds', clock_timestamp());
  v_entry := sha256(
    int4send(octet_length(p_payload)) || p_payload
    || int4send(octet_length(p_signature)) || p_signature
    || int4send(8) || int8send((extract(epoch from v_at) * 1000)::bigint));
  insert into app.receipt_log (seq, entry, head, recorded_at)
  values (v_seq, v_entry, sha256(v_head || v_entry), v_at);
  insert into app.receipts (grant_hash, share_id, seq, payload, signature)
  values (p_grant_hash, p_id, v_seq, p_payload, p_signature);
  -- Bounds how many entries a receipt needs to reach a checkpoint.
  if v_seq % 256 = 0 then
    insert into app.receipt_checkpoints (seq) values (v_seq) on conflict do nothing;
  end if;
exception
  when check_violation then
    raise exception 'invalid receipt' using errcode = 'SH400';
end
$$;

-- "later" joins the 32-byte entries between the receipt and its checkpoint.
create function api.list_receipts(p_session bytea, p_id text)
returns table (
  payload bytea, signature bytea, recorded_at timestamptz, seq bigint, before bytea,
  checkpoint_seq bigint, checkpoint_head bytea, later bytea)
language sql stable security definer set search_path = '' as $$
  select r.payload, r.signature, l.recorded_at, r.seq,
    coalesce(previous.head, decode(repeat('00', 32), 'hex')), c.seq, c.head,
    (select string_agg(n.entry, ''::bytea order by n.seq) from app.receipt_log n
     where n.seq > r.seq and n.seq <= c.seq)
  from app.shares s
  join app.receipts r on r.share_id = s.id
  join app.receipt_log l on l.seq = r.seq
  left join app.receipt_log previous on previous.seq = r.seq - 1
  left join lateral (
    select k.seq, h.head from app.receipt_checkpoints k join app.receipt_log h using (seq)
    where k.seq >= r.seq order by k.seq limit 1) c on true
  where s.id = p_id and s.owner_id = app.require_session(p_session, 'full')
  order by r.seq
  limit 100
$$;

create function api.make_checkpoint() returns void
language sql security definer set search_path = '' as $$
  insert into app.receipt_checkpoints (seq)
  select max(l.seq) from app.receipt_log l having max(l.seq) is not null
  on conflict do nothing
$$;

create function api.list_checkpoints(p_before bigint, p_limit integer)
returns table (seq bigint, head bytea, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.seq, l.head, c.created_at
  from app.receipt_checkpoints c join app.receipt_log l using (seq)
  where p_before is null or c.seq < p_before
  order by c.seq desc
  limit least(greatest(p_limit, 1), 100)
$$;

-- The entries after p_after, joined, up to the newest checkpoint.
create function api.read_log(p_after bigint, p_limit integer) returns bytea
language sql stable security definer set search_path = '' as $$
  select string_agg(l.entry, ''::bytea order by l.seq) from app.receipt_log l
  where l.seq > p_after and l.seq <= p_after + least(greatest(p_limit, 1), 1000)
    and l.seq <= (select max(c.seq) from app.receipt_checkpoints c)
$$;

-- Confirmed payees --------------------------------------------------------------------------

create function api.add_payee(p_session bytea, p_id text, p_sealed bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_session(p_session, 'full');
begin
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 1));
  if (select count(*) from app.payees p where p.user_id = v_user) >= 500 then
    raise exception 'too many payees' using errcode = 'SH429';
  end if;
  insert into app.payees (id, user_id, sealed) values (p_id, v_user, p_sealed);
exception
  when unique_violation then
    raise exception 'payee exists' using errcode = 'SH409';
end
$$;

create function api.list_payees(p_session bytea) returns table (id text, sealed bytea)
language sql stable security definer set search_path = '' as $$
  select p.id, p.sealed from app.payees p
  where p.user_id = app.require_session(p_session, 'full')
  order by p.created_at desc
$$;

create function api.remove_payee(p_session bytea, p_id text) returns void
language sql security definer set search_path = '' as $$
  delete from app.payees p
  where p.id = p_id and p.user_id = app.require_session(p_session, 'full')
$$;

call app.secure_functions();
