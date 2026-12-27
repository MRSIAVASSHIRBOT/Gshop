# G_SHOP Production Release Runbook

## Release controls
- Production Pages project: `gshop` (custom domain: `gshop11.ir`).
- Production Worker: `gahop`.
- Production D1: `gshop-db`.
- Worker binding preservation: when uploading a new version, use Cloudflare's `keep_bindings` for `secret_text`, `plain_text`, and `d1`; never re-enter or print secret values.
- Maintenance switch: `COMMERCE_MAINTENANCE_MODE=true` blocks new order creation, payment callbacks/requests, and admin mutations while keeping health/catalogue/read-only routes available.

## Inventory hold policy
- New orders reserve each selected variant for 60 minutes.
- The 60-minute duration is G_SHOP's internal inventory-hold policy, not a claim about Zibal or DigiPay ticket expiry.
- A Worker Cron Trigger runs every five minutes and expires overdue reservations.
- Expiry restores reserved inventory, cancels the pending order, and moves any unresolved payment to manual review.
- A provider-verified late payment never revives an expired reservation automatically. It remains in review for reconciliation/refund handling.
- Provider-verified success on a legacy pending order creates a fresh atomic reservation at callback time. If stock cannot be reserved, the payment remains in review rather than confirming an unfulfillable order.
- Admin confirmation of a legacy pending order without a reservation creates and commits a new reservation in the same D1 batch, but is blocked while any payment is pending or under review.
- Existing legacy pending orders are not auto-cancelled or auto-reserved by the migration.

## Production deployment sequence
1. Confirm latest PR Quality checks and Workflow Security Audit are green; verify the Preview deployment.
2. Export production D1 and record a current Time Travel bookmark.
3. Deploy the new Worker version with `COMMERCE_MAINTENANCE_MODE=true`, preserving all existing bindings and secrets.
4. Verify the maintenance response blocks checkout/payment/admin mutations while read-only health and catalogue routes still work.
5. Apply `migrations/0001_inventory_reservations.sql` and `migrations/0002_reservation_order_guards.sql` to production D1.
6. Verify all expected reservation tables/triggers and coupon ledger objects exist; confirm existing orders/payments remain unchanged.
7. Deploy the new Worker version with maintenance still enabled and verify health, catalogue, order tracking, admin login, and reservation logic.
8. Configure `*/5 * * * *` on Worker `gahop`; verify the schedule is present.
9. Disable maintenance mode only after migrations, Worker version, and Cron are confirmed.
10. Mark PR #33 ready, merge it to `main`, and verify the Pages production deployment and custom domain.
11. Monitor Worker errors, D1 reservation states, payment-review queue, and checkout responses.

## Legacy payment/order handling
- Do not bulk-cancel or bulk-reserve legacy pending orders.
- Legacy Zibal/DigiPay callbacks must first pass provider verification and amount/order matching.
- The Worker then attempts a fresh stock reservation atomically. Insufficient stock or an invalid variant results in manual review.
- Admin cannot manually confirm an order while any associated payment is pending or under review.
- Legacy orders without unresolved payments can be manually confirmed only if current stock can be reserved.

## Rollback
- Keep maintenance enabled during rollback.
- If a migration fails before checkout is reopened, restore D1 to the recorded pre-migration Time Travel bookmark; do not restore after new customer writes have been accepted.
- If the Worker version is faulty, deploy the previous known-good Worker version while maintenance remains enabled.
- Do not reverse reservation migrations or restore an old D1 snapshot over new customer orders after checkout has reopened.
- Re-run health/catalogue/admin smoke checks before disabling maintenance.
