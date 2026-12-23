-- Sealhand foundation: private tables, a function-only API surface and least-privilege roles.
--
-- app  holds every table. Nothing outside this database may name them.
-- api  holds the only functions the Worker can run.

create schema app;
create schema api;
revoke all on schema app, api from public;

-- Roles belong to the whole server, so a restore onto an existing one must not fail here.
do $$
begin
  -- Owns the api functions. It cannot log in and does not bypass row-level security.
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'sealhand_definer') then
    create role sealhand_definer nologin noinherit nobypassrls;
  end if;
  -- What the Worker logs in as. Login and password are set per environment, never in a migration.
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'sealhand_api') then
    create role sealhand_api nologin noinherit nobypassrls;
  end if;
end
$$;

grant usage on schema app to sealhand_definer;
grant usage on schema api to sealhand_api, sealhand_definer;

-- New functions are executable by everyone unless this is removed first.
alter default privileges in schema app, api revoke execute on functions from public;

create table app.plans (
  id text primary key check (id ~ '^[a-z_]{1,32}$'),
  max_file_bytes bigint not null check (max_file_bytes > 0),
  max_age_seconds integer not null check (max_age_seconds > 0),
  max_active_bytes bigint not null check (max_active_bytes >= max_file_bytes)
);

insert into app.plans (id, max_file_bytes, max_age_seconds, max_active_bytes) values
  ('anonymous', 25 * 1024 * 1024, 24 * 3600, 50 * 1024 * 1024),
  ('free', 50 * 1024 * 1024, 7 * 24 * 3600, 150 * 1024 * 1024);

create table app.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan_id text not null default 'free' references app.plans (id),
  -- Keyed hash, to find sign-in settings. Addresses themselves stay in Supabase Auth.
  email_hash bytea not null unique check (octet_length(email_hash) = 32),
  created_at timestamptz not null default now()
);

-- Sealed by the browser. The server cannot open any of these.
create table app.vault_keys (
  user_id uuid primary key references app.profiles (user_id) on delete cascade,
  -- Chosen by the browser and mixed into everything it seals, binding values to one account.
  account_ref text not null unique check (account_ref ~ '^[A-Za-z0-9_-]{22}$'),
  kdf_salt bytea not null check (octet_length(kdf_salt) = 16),
  kdf_memory integer not null check (kdf_memory between 65536 and 1048576),
  kdf_iterations integer not null check (kdf_iterations between 3 and 16),
  sealed_by_password bytea not null check (octet_length(sealed_by_password) = 61),
  sealed_by_recovery bytea not null check (octet_length(sealed_by_recovery) = 61),
  sealed_identity bytea not null check (octet_length(sealed_identity) between 30 and 512),
  sealed_signing_key bytea not null check (octet_length(sealed_signing_key) = 61),
  recipient text not null check (recipient ~ '^age1pq1[a-z0-9]+$' and length(recipient) = 1959),
  signing_public_key bytea not null check (octet_length(signing_public_key) = 32),
  recovery_token_hash bytea not null check (octet_length(recovery_token_hash) = 32),
  updated_at timestamptz not null default now()
);

create type app.session_level as enum ('verified', 'full');

create table app.sessions (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- verified: proved control of the email only, enough to set up or recover an account.
  -- full: also proved the password or recovery key.
  level app.session_level not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user on app.sessions (user_id);
create index sessions_expiry on app.sessions (expires_at);

create type app.share_state as enum ('uploading', 'ready', 'consumed', 'revoked', 'expired');

create table app.shares (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  -- Cleared, not cascaded, when an account goes: the row must outlive it until storage is freed.
  owner_id uuid references app.profiles (user_id) on delete set null,
  -- Keyed hash of the sender's network address, for quotas on sends without an account.
  sender_hash bytea not null check (octet_length(sender_hash) = 32),
  state app.share_state not null default 'uploading',
  manage_token_hash bytea not null check (octet_length(manage_token_hash) = 32),
  link_token_hash bytea not null check (octet_length(link_token_hash) = 32),
  access_token_hash bytea not null check (octet_length(access_token_hash) = 32),
  password_salt bytea check (octet_length(password_salt) = 16),
  sealed_identity bytea not null check (octet_length(sealed_identity) between 30 and 512),
  sealed_metadata bytea check (octet_length(sealed_metadata) between 1 and 8192),
  sealed_label bytea check (octet_length(sealed_label) between 29 and 1024),
  size_bytes bigint not null check (size_bytes > 0),
  part_count integer not null check (part_count between 1 and 100),
  max_opens integer check (max_opens between 1 and 100),
  opens integer not null default 0 check (opens >= 0),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  upload_deadline timestamptz not null,
  expires_at timestamptz not null,
  blobs_deleted_at timestamptz,
  check (max_opens is null or opens <= max_opens),
  check (expires_at > created_at),
  check (state <> 'ready' or sealed_metadata is not null)
);
create index shares_owner on app.shares (owner_id, created_at desc) where owner_id is not null;
create index shares_sender on app.shares (sender_hash) where blobs_deleted_at is null;
create index shares_cleanup on app.shares (expires_at) where blobs_deleted_at is null;

-- Parts carry no hash: the browser verifies the whole file end to end, and hashing here would
-- cost more CPU than the Worker is allowed.
create table app.share_parts (
  share_id text not null references app.shares (id) on delete cascade,
  part_number integer not null check (part_number >= 0),
  size_bytes integer not null check (size_bytes between 1 and 5 * 1024 * 1024),
  primary key (share_id, part_number)
);

-- One row per successful open. Lets a dropped download resume without using a second open.
create table app.share_grants (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  share_id text not null references app.shares (id) on delete cascade,
  expires_at timestamptz not null
);
create index share_grants_share on app.share_grants (share_id);
create index share_grants_expiry on app.share_grants (expires_at);

create table app.rate_limits (
  key_hash bytea not null check (octet_length(key_hash) = 32),
  action text not null check (action ~ '^[a-z_.]{1,40}$'),
  window_start timestamptz not null,
  hits integer not null default 1 check (hits > 0),
  primary key (key_hash, action, window_start)
);
create index rate_limits_window on app.rate_limits (window_start);

-- Shared free-tier budgets. storage counts reserved bytes; egress restarts each month.
create table app.usage (
  metric text not null check (metric in ('storage', 'egress')),
  period date not null,
  bytes bigint not null default 0 check (bytes >= 0),
  max_bytes bigint not null check (max_bytes > 0),
  primary key (metric, period)
);
insert into app.usage (metric, period, max_bytes)
values ('storage', '2000-01-01', 900 * 1024 * 1024);

do $$
declare
  t record;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
    execute format('alter table app.%I force row level security', t.tablename);
    execute format(
      'create policy definer_only on app.%I to sealhand_definer using (true) with check (true)',
      t.tablename);
    execute format(
      'grant select, insert, update, delete on app.%I to sealhand_definer', t.tablename);
  end loop;
end
$$;
revoke insert, update, delete on app.plans from sealhand_definer;
