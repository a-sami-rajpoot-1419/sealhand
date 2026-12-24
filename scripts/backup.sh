#!/usr/bin/env bash
# Saves accounts and every record of the app, encrypted. Sealed files are not included: they last for
# days, and no one but their recipients can open them.
#   scripts/backup.sh <age recipient> <new file>
# Needs Docker, the age tool, and ADMIN_DATABASE_URL (or supabase/.env).
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

recipient=${1:?Give the age recipient that may open the backup}
target=${2:?Give the name of the new file}
[[ ! -e "$target" ]] || { echo "$target already exists" >&2; exit 1; }
[[ -n "${ADMIN_DATABASE_URL:-}" ]] || { set -a; . supabase/.env; set +a; }
export ADMIN_DATABASE_URL

# Sessions are left out, so that everyone signs in again after a restore.
# An unfinished file must never look like a backup, so it gets its name at the end.
trap 'rm -f "$target.part"' EXIT
# A remote database must prove that it is Supabase's before it is sent the password.
tls=()
case "$ADMIN_DATABASE_URL" in
  *@127.0.0.1:* | *@localhost:*) ;;
  *) tls=(-e PGSSLMODE=verify-full -e PGSSLROOTCERT=/ca.crt -v "$PWD/supabase/ca.crt:/ca.crt:ro") ;;
esac
docker run --rm --network host -e ADMIN_DATABASE_URL "${tls[@]}" postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325 sh -c \
  'pg_dump "$ADMIN_DATABASE_URL" --data-only --no-owner --no-privileges \
    --table="app.*" --exclude-table-data=app.sessions --exclude-table-data=app.rate_limits \
    --table=auth.users --table=auth.identities' |
  "${AGE_BIN:-age}" -r "$recipient" -o "$target.part"
mv "$target.part" "$target"
echo "Saved $target"
