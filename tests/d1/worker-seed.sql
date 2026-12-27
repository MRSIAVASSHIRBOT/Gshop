INSERT INTO products (id, name, price, active)
VALUES (100, 'Concurrent checkout test', 1200000, 1);

INSERT INTO variants (id, product_id, color, size, stock, extra_price)
VALUES (100, 100, 'مشکی', 'M', 1, 0);

INSERT INTO coupons (code, active, uses, max_uses, min_total, expires_at, type, value, label)
VALUES ('RACE1', 1, 0, 1, 0, NULL, 'percent', 10, 'Concurrent test');

INSERT INTO variants (id, product_id, color, size, stock, extra_price)
VALUES (101, 100, 'سفید', 'L', 1, 0);

INSERT INTO orders (id, order_no, name, phone, subtotal, total, status)
VALUES (101, 'D1-EXPIRY-TEST', 'مشتری آزمایشی', '09123456789', 100, 100, 'pending');
INSERT INTO payments (track_id, order_no, amount, status, created_at)
VALUES ('d1-expiry-payment', 'D1-EXPIRY-TEST', 100, 'pending', datetime('now'));
INSERT INTO inventory_reservations (reservation_id, order_id, expires_at)
VALUES ('D1-EXPIRY-TEST', 101, datetime('now', '-1 minute'));
INSERT INTO inventory_reservation_items (reservation_id, variant_id, quantity)
VALUES ('D1-EXPIRY-TEST', 101, 1);
