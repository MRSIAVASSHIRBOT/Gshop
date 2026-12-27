#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
STATE_DIR="$(mktemp -d)"
trap 'rm -rf "$STATE_DIR"' EXIT

DB_NAME="gshop-d1-migration-tests"
WRANGLER=(npx --yes wrangler@4.177.0)

run_d1() {
  "${WRANGLER[@]}" d1 execute "$DB_NAME" \
    --config tests/d1/wrangler.toml \
    --local \
    --persist-to "$STATE_DIR" \
    --yes "$@"
}

run_d1 --file tests/d1/base-schema.sql
run_d1 --file migrations/0001_inventory_reservations.sql
run_d1 --file migrations/0002_reservation_order_guards.sql
run_d1 --file tests/d1/smoke-test.sql

# This must fail at the database guard; it must not decrement stock or create a ledger item.
if run_d1 --command "INSERT INTO inventory_reservation_items (reservation_id, variant_id, quantity) VALUES ('d1-insufficient', 2, 1)"; then
  echo "Expected the local D1 stock guard to reject an unavailable variant." >&2
  exit 1
fi

run_d1 --command "INSERT INTO d1_test_assertions SELECT 'failed reservation leaves stock and ledger unchanged', CASE WHEN (SELECT stock FROM variants WHERE id = 2) = 0 AND NOT EXISTS (SELECT 1 FROM inventory_reservation_items WHERE reservation_id = 'd1-insufficient') THEN 1 ELSE 0 END"
run_d1 --command "SELECT name, passed FROM d1_test_assertions ORDER BY name"
