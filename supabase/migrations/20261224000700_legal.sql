-- Versions of the legal texts, and who agreed to which.

do $$
begin
  execute format('grant sealhand_definer to %I with set true, inherit true', current_user);
end
$$;

create table app.legal_documents (
  id text not null check (id ~ '^[a-z-]{1,40}$'),
  version date not null,
  -- Of the text as published, so it can be shown later what a person agreed to.
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  needs_agreement boolean not null,
  primary key (id, version)
);

create table app.legal_acceptances (
  user_id uuid not null references app.profiles (user_id) on delete cascade,
  document_id text not null,
  version date not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, document_id, version),
  foreign key (document_id, version) references app.legal_documents (id, version)
);

do $$
declare
  t text;
begin
  foreach t in array array['legal_documents', 'legal_acceptances'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format(
      'create policy definer_only on app.%I to sealhand_definer using (true) with check (true)', t);
  end loop;
end
$$;
-- Published texts change only through a migration, and an agreement is never edited.
grant select on app.legal_documents to sealhand_definer;
grant select, insert on app.legal_acceptances to sealhand_definer;

-- Written by the role that runs migrations, which the policy above does not cover.
alter table app.legal_documents no force row level security;
insert into app.legal_documents (id, version, sha256, needs_agreement) values
  ('terms', '2026-12-23', 'cabff523013e5c121d7be1e00a09b79f2aff4a308e7418031bbabd5c0baa4734', true),
  ('acceptable-use', '2026-12-23', '2051a94e4ee95b72aae60481e47289745056144cb6590a1776ac41678c1185c2', true),
  ('privacy', '2026-12-23', '4a4fc93870db785e78b9969c89c9592d77c0f7efd39914e578b91f9c2756af73', false),
  ('cookies', '2026-12-23', '91b88906c40e719fd040e7cc89c3a7dc54a735c8cc930251a686611a70e51d61', false),
  ('takedown', '2026-12-23', 'de853ea224ae8fcf96ba6247204ce4aa609ce228daf99052f6e768c604d7ca2d', false),
  ('subprocessors', '2026-12-23', '02629a959e4546b96ff9fa997b93f89ac5bb3c4028a16416cd73f088ee852cb7', false),
  ('security', '2026-12-23', '1098c54a57b55d931318080d0844074711de70ef5f51d53b5158a1bbe6d0b06f', false);
alter table app.legal_documents force row level security;

-- Any published version is valid, because during an update some visitors still see the last one.
-- api.pending_agreements then asks them for the newer one.
create function app.accept_legal(p_user uuid, p_accepted jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from app.legal_documents d where d.needs_agreement
    group by d.id
    having not coalesce(bool_or(d.version::text = p_accepted ->> d.id), false)
  ) then
    raise exception 'agreement missing' using errcode = 'SH400';
  end if;
  insert into app.legal_acceptances (user_id, document_id, version)
  select p_user, d.id, d.version from app.legal_documents d
  where d.needs_agreement and d.version::text = p_accepted ->> d.id
  on conflict do nothing;
end
$$;

create function api.accept_legal(p_session bytea, p_accepted jsonb) returns void
language sql security definer set search_path = '' as $$
  select app.accept_legal(app.require_session(p_session, 'full'), p_accepted)
$$;

create function api.pending_agreements(p_session bytea) returns table (id text)
language sql stable security definer set search_path = '' as $$
  with who as materialized (select app.require_session(p_session, 'full') as user_id)
  select d.id from app.legal_documents d, who
  where d.needs_agreement
  group by d.id, who.user_id
  having not exists (
    select 1 from app.legal_acceptances a
    where a.user_id = who.user_id and a.document_id = d.id and a.version = max(d.version))
  order by d.id
$$;

-- As before, and stores the agreement in the same step. The version without it stays while older
-- servers may still call it. Accounts made that way are asked later.
create function api.create_account(
  p_session bytea, p_email_hash bytea, p_account_ref text, p_kdf_salt bytea,
  p_kdf_memory integer, p_kdf_iterations integer, p_sealed_by_password bytea,
  p_sealed_by_recovery bytea, p_sealed_identity bytea, p_sealed_signing_key bytea,
  p_recipient text, p_signing_public_key bytea, p_recovery_token_hash bytea, p_accepted jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_session(p_session, 'verified');
begin
  perform api.create_account(p_session, p_email_hash, p_account_ref, p_kdf_salt, p_kdf_memory,
    p_kdf_iterations, p_sealed_by_password, p_sealed_by_recovery, p_sealed_identity,
    p_sealed_signing_key, p_recipient, p_signing_public_key, p_recovery_token_hash);
  perform app.accept_legal(v_user, p_accepted);
end
$$;

call app.secure_functions();
