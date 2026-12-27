
CREATE TABLE inventory_reservations (
  reservation_id TEXT PRIMARY KEY,
  order_id INTEGER NOT NULL UNIQUE CHECK (order_id > 0),
  state TEXT NOT NULL DEFAULT 'reserved'
    CHECK (state IN ('reserved', 'committed', 'released', 'expired', 'restocked')),
  expires_at TEXT,
  transition_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE inventory_reservation_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reservation_id TEXT NOT NULL,
  variant_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (reservation_id, variant_id)
);

CREATE INDEX idx_inventory_reservations_state_expiry
  ON inventory_reservations(state, expires_at);

CREATE INDEX idx_inventory_reservation_items_variant
  ON inventory_reservation_items(variant_id);

CREATE TRIGGER inventory_reservations_validate_order_insert
BEFORE INSERT ON inventory_reservations
BEGIN
  SELECT RAISE(ABORT, 'inventory_order_missing')
  WHERE NOT EXISTS (SELECT 1 FROM orders WHERE id = NEW.order_id);
END;

CREATE TRIGGER inventory_reservations_identity_immutable
BEFORE UPDATE OF reservation_id, order_id ON inventory_reservations
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_identity_immutable');
END;

CREATE TRIGGER inventory_reservations_validate_transition
BEFORE UPDATE OF state ON inventory_reservations
WHEN NEW.state <> OLD.state
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_empty')
  WHERE NEW.state = 'committed'
    AND NOT EXISTS (
      SELECT 1 FROM inventory_reservation_items
      WHERE reservation_id = OLD.reservation_id
    );

  SELECT RAISE(ABORT, 'inventory_invalid_transition')
  WHERE NOT (
    (OLD.state = 'reserved' AND NEW.state IN ('committed', 'released', 'expired'))
    OR (OLD.state = 'committed' AND NEW.state = 'restocked')
  );

  SELECT RAISE(ABORT, 'inventory_variant_missing')
  WHERE NEW.state IN ('released', 'expired', 'restocked')
    AND EXISTS (
      SELECT 1
      FROM inventory_reservation_items ri
      LEFT JOIN variants v ON v.id = ri.variant_id
      WHERE ri.reservation_id = OLD.reservation_id AND v.id IS NULL
    );
END;

CREATE TRIGGER inventory_reservations_restore_stock
AFTER UPDATE OF state ON inventory_reservations
WHEN (OLD.state = 'reserved' AND NEW.state IN ('released', 'expired'))
  OR (OLD.state = 'committed' AND NEW.state = 'restocked')
BEGIN
  UPDATE variants
  SET stock = stock + (
    SELECT ri.quantity
    FROM inventory_reservation_items ri
    WHERE ri.reservation_id = NEW.reservation_id
      AND ri.variant_id = variants.id
  )
  WHERE id IN (
    SELECT variant_id FROM inventory_reservation_items
    WHERE reservation_id = NEW.reservation_id
  );
END;

CREATE TRIGGER inventory_reservation_items_validate_insert
BEFORE INSERT ON inventory_reservation_items
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_not_active')
  WHERE NOT EXISTS (
    SELECT 1 FROM inventory_reservations
    WHERE reservation_id = NEW.reservation_id AND state = 'reserved'
  );
  SELECT RAISE(ABORT, 'inventory_insufficient_stock')
  WHERE NOT EXISTS (
    SELECT 1 FROM variants
    WHERE id = NEW.variant_id AND stock >= NEW.quantity
  );
END;

CREATE TRIGGER inventory_reservation_items_decrement_stock
AFTER INSERT ON inventory_reservation_items
BEGIN
  UPDATE variants SET stock = stock - NEW.quantity
  WHERE id = NEW.variant_id AND stock >= NEW.quantity;
END;

CREATE TRIGGER inventory_reservation_items_immutable_update
BEFORE UPDATE ON inventory_reservation_items
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_items_immutable');
END;

CREATE TRIGGER inventory_reservation_items_immutable_delete
BEFORE DELETE ON inventory_reservation_items
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservation_items_immutable');
END;

CREATE TRIGGER inventory_reservations_immutable_delete
BEFORE DELETE ON inventory_reservations
BEGIN
  SELECT RAISE(ABORT, 'inventory_reservations_immutable');
END;
