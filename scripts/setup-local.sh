#!/usr/bin/env bash
# Prepares local settings after `supabase start`. Safe to run again: it only fills in what changed.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

supabase=${SUPABASE_CLI:-supabase}
env_file=apps/api/.env
status=$("$supabase" status -o env 2>/dev/null)
value() { sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}\$/\1/p" <<<"$status"; }

secret=$(value SECRET_KEY)
db_url=$(value DB_URL)
[[ -n "$secret" && -n "$db_url" ]] || { echo "Is Supabase running? Try: supabase start" >&2; exit 1; }

hash_key=$(sed -n 's/^HASH_KEY=//p' "$env_file" 2>/dev/null || true)
[[ -n "$hash_key" ]] || hash_key=$(openssl rand -base64 32)
password=$(openssl rand -hex 24)

docker exec -i supabase_db_sealhand psql -q -U postgres -v ON_ERROR_STOP=1 \
  <<<"alter role sealhand_api login password '$password'"

cat >"$env_file" <<EOF
SUPABASE_SECRET_KEY=$secret
HASH_KEY=$hash_key
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB=${db_url/postgres:postgres@/sealhand_api:$password@}
EOF

cat >e2e/.env <<EOF
SUPABASE_URL=$(value API_URL)
SUPABASE_SECRET_KEY=$secret
MAILPIT_URL=$(value MAILPIT_URL)
EOF
cat >supabase/.env <<EOF
ADMIN_DATABASE_URL=$db_url
EOF
echo "Wrote $env_file, e2e/.env and supabase/.env"
