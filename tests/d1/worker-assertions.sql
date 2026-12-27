INSERT INTO d1_test_assertions
SELECT 'worker checkout created exactly one order and reservation',
       CASE WHEN
         (SELECT COUNT(*) FROM orders WHERE coupon_code = 'RACE1') = 1
         AND (SELECT COUNT(*) FROM inventory_reservations r
              INNER JOIN orders o ON o.id = r.order_id
              WHERE o.coupon_code = 'RACE1') = 1
       THEN 1 ELSE 0 END;

INSERT INTO d1_test_assertions
SELECT 'worker checkout decremented the final unit exactly once',
       CASE WHEN (SELECT stock FROM variants WHERE id = 100) = 0
       THEN 1 ELSE 0 END;

INSERT INTO d1_test_assertions
SELECT 'worker checkout consumed the coupon exactly once',
       CASE WHEN (SELECT uses FROM coupons WHERE code = 'RACE1') = 1
       THEN 1 ELSE 0 END;

INSERT INTO d1_test_assertions
SELECT 'worker checkout created exactly one order item',
       CASE WHEN (SELECT COUNT(*) FROM order_items oi
                  INNER JOIN orders o ON o.id = oi.order_id
                  WHERE o.coupon_code = 'RACE1') = 1
       THEN 1 ELSE 0 END;
