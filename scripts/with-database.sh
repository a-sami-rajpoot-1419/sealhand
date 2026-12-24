#!/usr/bin/env bash
# Runs a command with TEST_DATABASE_URL set to a temporary, in-memory Postgres.
# Set TEST_DATABASE_URL yourself to use another server; it must accept a superuser login.
set -euo pipefail

if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
  container=$(docker run -d --rm --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=supabase_admin -e POSTGRES_HOST_AUTH_METHOD=trust \
    -p 127.0.0.1::5432 postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325 -c max_connections=300)
  trap 'docker stop -t 0 "$container" >/dev/null' EXIT
  address=$(docker port "$container" 5432/tcp)
  for _ in $(seq 60); do
    # Over TCP, because the image's setup phase already answers on its local socket.
    docker exec "$container" pg_isready -q -h 127.0.0.1 && break
    sleep 0.5
  done
  export TEST_DATABASE_URL="postgres://supabase_admin@${address}/postgres"
fi

"$@"
