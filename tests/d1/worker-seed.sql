INSERT INTO products (id, name, price, active)
VALUES (100, 'Concurrent checkout test', 1200000, 1);

INSERT INTO variants (id, product_id, color, size, stock, extra_price)
VALUES (100, 100, 'مشکی', 'M', 1, 0);

INSERT INTO coupons (code, active, uses, max_uses, min_total, expires_at, type, value, label)
VALUES ('RACE1', 1, 0, 1, 0, NULL, 'percent', 10, 'Concurrent test');
