
CREATE TRIGGER inventory_reservations_commit_guard
BEFORE UPDATE OF state ON inventory_reservations
WHEN OLD.state = 'reserved' AND NEW.state = 'committed'
BEGIN
  SELECT RAISE(ABORT, 'inventory_order_not_pending')
  WHERE NOT EXISTS (
    SELECT 1 FROM orders
    WHERE id = OLD.order_id AND status = 'pending'
  );

  SELECT RAISE(ABORT, 'inventory_reservation_expired')
  WHERE NEW.expires_at IS NOT NULL AND datetime(NEW.expires_at) <= datetime('now');

  SELECT RAISE(ABORT, 'inventory_commit_not_authorized')
  WHERE NOT (
    (NEW.transition_reason = 'zero_total' AND EXISTS (
      SELECT 1 FROM orders WHERE id = OLD.order_id AND total = 0
    ))
    OR (
      NEW.transition_reason = 'admin_confirmed'
      AND NOT EXISTS (
        SELECT 1 FROM payments p
        INNER JOIN orders o ON o.order_no = p.order_no
        WHERE o.id = OLD.order_id AND p.status IN ('pending', 'review')
      )
    )
    OR EXISTS (
      SELECT 1 FROM payments p
      INNER JOIN orders o ON o.order_no = p.order_no
      WHERE o.id = OLD.order_id AND p.status = 'verified'
    )
  );
END;

CREATE TRIGGER orders_confirmation_requires_committed_reservation
BEFORE UPDATE OF status ON orders
WHEN OLD.status = 'pending' AND NEW.status = 'confirmed'
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_not_committed')
  WHERE NOT EXISTS (
    SELECT 1 FROM inventory_reservations
    WHERE order_id = OLD.id AND state = 'committed'
  );
END;

CREATE TRIGGER orders_pending_cancel_requires_released_reservation
BEFORE UPDATE OF status ON orders
WHEN OLD.status = 'pending' AND NEW.status = 'cancelled'
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_not_released')
  WHERE EXISTS (
    SELECT 1 FROM inventory_reservations
    WHERE order_id = OLD.id AND state NOT IN ('released', 'expired')
  );
END;

CREATE TRIGGER orders_confirmed_cancel_requires_restocked_reservation
BEFORE UPDATE OF status ON orders
WHEN OLD.status = 'confirmed' AND NEW.status = 'cancelled'
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_not_restocked')
  WHERE EXISTS (
    SELECT 1 FROM inventory_reservations
    WHERE order_id = OLD.id AND state <> 'restocked'
  );
END;

CREATE TABLE coupon_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL UNIQUE,
  coupon_code TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_coupon_redemptions_code
  ON coupon_redemptions(coupon_code);

CREATE TRIGGER coupon_redemptions_validate_and_increment
BEFORE INSERT ON coupon_redemptions
BEGIN
  SELECT RAISE(ABORT, 'coupon_not_available')
  WHERE NOT EXISTS (
    SELECT 1
    FROM coupons c
    INNER JOIN orders o ON o.id = NEW.order_id
    WHERE c.code = NEW.coupon_code
      AND c.active = 1
      AND (c.max_uses IS NULL OR c.uses < c.max_uses)
      AND (c.expires_at IS NULL OR datetime(c.expires_at) >= datetime('now'))
      AND (c.min_total IS NULL OR c.min_total <= o.subtotal)
      AND o.coupon_code = NEW.coupon_code
  );

  UPDATE coupons SET uses = uses + 1
  WHERE code = NEW.coupon_code;
END;

CREATE TRIGGER coupon_redemptions_immutable_update
BEFORE UPDATE ON coupon_redemptions
BEGIN
  SELECT RAISE(ABORT, 'coupon_redemptions_immutable');
END;

CREATE TRIGGER coupon_redemptions_immutable_delete
BEFORE DELETE ON coupon_redemptions
BEGIN
  SELECT RAISE(ABORT, 'coupon_redemptions_immutable');
END;

CREATE TRIGGER variants_prevent_delete_with_active_reservation
BEFORE DELETE ON variants
WHEN EXISTS (
  SELECT 1
  FROM inventory_reservation_items ri
  INNER JOIN inventory_reservations r ON r.reservation_id = ri.reservation_id
  WHERE ri.variant_id = OLD.id AND r.state IN ('reserved', 'committed')
)
BEGIN
  SELECT RAISE(ABORT, 'variant_has_inventory_reservation');
END;
