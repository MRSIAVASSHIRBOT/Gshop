CREATE TABLE d1_test_assertions (
  name TEXT PRIMARY KEY,
  passed INTEGER NOT NULL CHECK (passed = 1)
);

INSERT INTO orders (id, order_no) VALUES (1, 'D1-TEST-1');
INSERT INTO inventory_reservations (reservation_id, order_id)
VALUES ('d1-release', 1);
INSERT INTO inventory_reservation_items (reservation_id, variant_id, quantity)
VALUES ('d1-release', 3, 1);

INSERT INTO d1_test_assertions
SELECT 'reservation decrements stock',
       CASE WHEN (SELECT stock FROM variants WHERE id = 3) = 0 THEN 1 ELSE 0 END;

UPDATE inventory_reservations SET state = 'released'
WHERE reservation_id = 'd1-release' AND state = 'reserved';
UPDATE inventory_reservations SET state = 'released'
WHERE reservation_id = 'd1-release' AND state = 'reserved';

INSERT INTO d1_test_assertions
SELECT 'release restores stock exactly once',
       CASE WHEN (SELECT stock FROM variants WHERE id = 3) = 1 THEN 1 ELSE 0 END;

UPDATE orders SET status = 'cancelled' WHERE id = 1 AND status = 'pending';
INSERT INTO d1_test_assertions
SELECT 'pending order can be cancelled after reservation release',
       CASE WHEN (SELECT status FROM orders WHERE id = 1) = 'cancelled' THEN 1 ELSE 0 END;

INSERT INTO orders (id, order_no, total) VALUES (2, 'D1-TEST-2', 100);
INSERT INTO payments (track_id, order_no, amount, status)
VALUES ('d1-payment', 'D1-TEST-2', 100, 'verified');
INSERT INTO inventory_reservations (reservation_id, order_id)
VALUES ('d1-restock', 2);
INSERT INTO inventory_reservation_items (reservation_id, variant_id, quantity)
VALUES ('d1-restock', 3, 1);
UPDATE inventory_reservations SET state = 'committed', transition_reason = 'payment_verified'
WHERE reservation_id = 'd1-restock';
UPDATE orders SET status = 'confirmed' WHERE id = 2 AND status = 'pending';

INSERT INTO d1_test_assertions
SELECT 'commit does not restore stock',
       CASE WHEN (SELECT stock FROM variants WHERE id = 3) = 0 THEN 1 ELSE 0 END;

UPDATE inventory_reservations SET state = 'restocked'
WHERE reservation_id = 'd1-restock';
UPDATE inventory_reservations SET state = 'restocked'
WHERE reservation_id = 'd1-restock';

INSERT INTO d1_test_assertions
SELECT 'explicit restock restores stock exactly once',
       CASE WHEN (SELECT stock FROM variants WHERE id = 3) = 1 THEN 1 ELSE 0 END;
UPDATE orders SET status = 'cancelled' WHERE id = 2 AND status = 'confirmed';

INSERT INTO orders (id, order_no) VALUES (3, 'D1-TEST-3');
INSERT INTO inventory_reservations (reservation_id, order_id)
VALUES ('d1-insufficient', 3);

INSERT INTO coupons (code, active, uses, max_uses, min_total)
VALUES ('ONCE', 1, 0, 1, 100);
INSERT INTO orders (id, order_no, subtotal, coupon_code)
VALUES (4, 'D1-COUPON-1', 150, 'ONCE');
INSERT INTO coupon_redemptions (order_id, coupon_code)
VALUES (4, 'ONCE');
INSERT INTO d1_test_assertions
SELECT 'coupon use increments once with redemption',
       CASE WHEN (SELECT uses FROM coupons WHERE code = 'ONCE') = 1 THEN 1 ELSE 0 END;
INSERT INTO orders (id, order_no, subtotal, coupon_code)
VALUES (5, 'D1-COUPON-2', 150, 'ONCE');

-- Admin confirmation must not bypass an unresolved gateway payment.
INSERT INTO orders (id, order_no, total) VALUES (6, 'D1-ADMIN-PENDING-PAYMENT', 100);
INSERT INTO payments (track_id, order_no, amount, status)
VALUES ('d1-admin-pending', 'D1-ADMIN-PENDING-PAYMENT', 100, 'pending');
INSERT INTO inventory_reservations (reservation_id, order_id)
VALUES ('d1-admin-pending-payment', 6);
INSERT INTO inventory_reservation_items (reservation_id, variant_id, quantity)
VALUES ('d1-admin-pending-payment', 3, 1);

-- A verified callback must not commit an inventory reservation after its hold deadline.
INSERT INTO orders (id, order_no, total) VALUES (7, 'D1-EXPIRED-COMMIT', 100);
INSERT INTO payments (track_id, order_no, amount, status)
VALUES ('d1-expired-payment', 'D1-EXPIRED-COMMIT', 100, 'verified');
INSERT INTO inventory_reservations (reservation_id, order_id, expires_at)
VALUES ('d1-expired-commit', 7, datetime('now', '-1 minute'));
INSERT INTO inventory_reservation_items (reservation_id, variant_id, quantity)
VALUES ('d1-expired-commit', 1, 1);
