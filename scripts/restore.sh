#!/usr/bin/env bash
# Puts a backup into a new database that has all migrations and no accounts.
#   scripts/restore.sh <age key file> <backup>
# Needs Docker, the age tool, and ADMIN_DATABASE_URL (or supabase/.env).
set -euo pipefail
cd "$(dirname "$0")/.."

key=${1:?Give the file with the age key}
backup=${2:?Give the backup}
[[ -n "${ADMIN_DATABASE_URL:-}" ]] || { set -a; . supabase/.env; set +a; }
export ADMIN_DATABASE_URL

# One transaction: a failure leaves the new database as it was. Migrations add a few rows that are in
# the backup too, so the tables are emptied first, but only when there is nobody in them.
{
  cat <<'SQL'
do $$
begin
  if exists (select 1 from app.profiles) or exists (select 1 from auth.users) then
    raise exception 'This database already has accounts. Restore only into a new one.';
  end if;
  execute (select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ')
    from pg_tables where schemaname = 'app');
end
$$;
SQL
  # Without this, a damaged backup would end the input early and its first part would be saved.
  "${AGE_BIN:-age}" -d -i "$key" "$backup" || echo 'do $$ begin raise exception $e$The backup could not be opened$e$; end $$;'
} | docker run --rm -i --network host -e ADMIN_DATABASE_URL postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325 sh -c \
  'psql "$ADMIN_DATABASE_URL" -X -q -o /dev/null -1 -v ON_ERROR_STOP=1'
echo 'Restored. Everyone has to sign in again.'
