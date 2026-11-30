#!/usr/bin/env bash
# Runs the database test kit (supabase/tests) against a throwaway PostgreSQL 16 database.
# Uses the standard PG* environment variables (PGHOST, PGPORT, PGUSER, PGPASSWORD).
# NEVER point this at the real Supabase project: the stub creates fake auth and storage schemas.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${OMNACARE_TEST_DB:-omnacare_test}"
dropdb --if-exists "$DB"
createdb "$DB"
psql -d "$DB" -v ON_ERROR_STOP=1 -q -f supabase/tests/supabase_stub.sql
for m in supabase/migrations/*.sql; do   # in order: 0001, 0002, ...
  psql -d "$DB" -v ON_ERROR_STOP=1 -q -f "$m"
done
out="$(psql -d "$DB" -f supabase/tests/db_tests.sql 2>&1)" || true
echo "$out"
if [[ "$(echo "$out" | tail -n 1)" != "ALL TESTS PASSED" ]]; then
  echo "Database tests FAILED" >&2
  exit 1
fi

# The one-paste setup file must match the migrations, and must apply cleanly on its own
bash scripts/build-setup-sql.sh >/dev/null
if ! git diff --quiet -- supabase/setup/all-migrations.sql 2>/dev/null; then
  echo "supabase/setup/all-migrations.sql is out of date: run npm run build:setup-sql and commit it" >&2
  exit 1
fi
dropdb --if-exists "${DB}_setup"
createdb "${DB}_setup"
psql -d "${DB}_setup" -v ON_ERROR_STOP=1 -q -f supabase/tests/supabase_stub.sql
psql -d "${DB}_setup" -v ON_ERROR_STOP=1 -q -f supabase/setup/all-migrations.sql
out2="$(psql -d "${DB}_setup" -f supabase/tests/db_tests.sql 2>&1)" || true
if [[ "$(echo "$out2" | tail -n 1)" != "ALL TESTS PASSED" ]]; then
  echo "$out2" | tail -20
  echo "Database tests FAILED on the one-paste setup file" >&2
  exit 1
fi
echo "ALL TESTS PASSED (also on the one-paste setup file)"
