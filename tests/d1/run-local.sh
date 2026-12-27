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
if run_d1 --command "UPDATE inventory_reservations SET state='committed', transition_reason='payment_verified' WHERE reservation_id = 'd1-expired-commit'"; then
  echo "Expected the database to reject a payment commit after reservation expiry." >&2
  exit 1
fi
run_d1 --command "INSERT INTO d1_test_assertions SELECT 'expired reservation cannot be committed', CASE WHEN (SELECT state FROM inventory_reservations WHERE reservation_id='d1-expired-commit')='reserved' AND (SELECT stock FROM variants WHERE id=1)=4 THEN 1 ELSE 0 END"
run_d1 --command "UPDATE inventory_reservations SET state='expired', transition_reason='reservation_timeout' WHERE reservation_id='d1-expired-commit' AND state='reserved'"
run_d1 --command "UPDATE orders SET status='cancelled' WHERE id=7 AND status='pending'"
run_d1 --command "INSERT INTO d1_test_assertions SELECT 'expired reservation restores stock and permits cancellation', CASE WHEN (SELECT stock FROM variants WHERE id=1)=5 AND (SELECT status FROM orders WHERE id=7)='cancelled' THEN 1 ELSE 0 END"
if run_d1 --command "UPDATE inventory_reservations SET state='committed', transition_reason='admin_confirmed' WHERE reservation_id = 'd1-admin-pending-payment'"; then
  echo "Expected admin confirmation to be rejected while a payment is pending/review." >&2
  exit 1
fi
run_d1 --command "INSERT INTO d1_test_assertions SELECT 'admin cannot confirm while gateway payment is unresolved', CASE WHEN (SELECT state FROM inventory_reservations WHERE reservation_id = 'd1-admin-pending-payment') = 'reserved' AND (SELECT status FROM orders WHERE id = 6) = 'pending' THEN 1 ELSE 0 END"
run_d1 --file tests/d1/worker-seed.sql
D1_STATE_DIR="$STATE_DIR" node tests/d1/worker-integration.mjs
run_d1 --file tests/d1/worker-assertions.sql

# This must fail at the database guard; it must not decrement stock or create a ledger item.
if run_d1 --command "INSERT INTO inventory_reservation_items (reservation_id, variant_id, quantity) VALUES ('d1-insufficient', 2, 1)"; then
  echo "Expected the local D1 stock guard to reject an unavailable variant." >&2
  exit 1
fi

run_d1 --command "INSERT INTO d1_test_assertions SELECT 'failed reservation leaves stock and ledger unchanged', CASE WHEN (SELECT stock FROM variants WHERE id = 2) = 0 AND NOT EXISTS (SELECT 1 FROM inventory_reservation_items WHERE reservation_id = 'd1-insufficient') THEN 1 ELSE 0 END"

if run_d1 --command "INSERT INTO coupon_redemptions (order_id, coupon_code) VALUES (5, 'ONCE')"; then
  echo "Expected the local D1 coupon usage guard to reject the second redemption." >&2
  exit 1
fi

if run_d1 --command "UPDATE orders SET status = 'confirmed' WHERE id = 4"; then
  echo "Expected the local D1 order guard to reject confirmation without a committed reservation." >&2
  exit 1
fi

if run_d1 --command "UPDATE orders SET status = 'cancelled' WHERE id = 3"; then
  echo "Expected the local D1 order guard to reject cancellation while stock remains reserved." >&2
  exit 1
fi

run_d1 --command "INSERT INTO d1_test_assertions SELECT 'coupon cap rejects duplicate redemption', CASE WHEN (SELECT uses FROM coupons WHERE code = 'ONCE') = 1 AND (SELECT COUNT(*) FROM coupon_redemptions WHERE coupon_code = 'ONCE') = 1 THEN 1 ELSE 0 END"
run_d1 --command "INSERT INTO d1_test_assertions SELECT 'order guard rejects confirmation without reservation', CASE WHEN (SELECT status FROM orders WHERE id = 4) = 'pending' THEN 1 ELSE 0 END"
run_d1 --command "INSERT INTO d1_test_assertions SELECT 'order guard rejects cancellation before release', CASE WHEN (SELECT status FROM orders WHERE id = 3) = 'pending' THEN 1 ELSE 0 END"
run_d1 --command "SELECT name, passed FROM d1_test_assertions ORDER BY name"
