
CREATE TRIGGER inventory_reservations_commit_guard
BEFORE UPDATE OF state ON inventory_reservations
WHEN OLD.state = 'reserved' AND NEW.state = 'committed'
BEGIN
  SELECT RAISE(ABORT, 'inventory_order_not_pending')
  WHERE NOT EXISTS (
    SELECT 1 FROM orders
    WHERE id = OLD.order_id AND status = 'pending'
  );

  SELECT RAISE(ABORT, 'inventory_commit_not_authorized')
  WHERE NOT (
    (NEW.transition_reason = 'zero_total' AND EXISTS (
      SELECT 1 FROM orders WHERE id = OLD.order_id AND total = 0
    ))
    OR NEW.transition_reason = 'admin_confirmed'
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
