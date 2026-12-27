CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  order_no TEXT NOT NULL UNIQUE,
  total INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  subtotal INTEGER NOT NULL DEFAULT 0,
  coupon_code TEXT
);

CREATE TABLE variants (
  id INTEGER PRIMARY KEY,
  stock INTEGER NOT NULL CHECK (stock >= 0)
);

CREATE TABLE payments (
  track_id TEXT PRIMARY KEY,
  order_no TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL
);

INSERT INTO variants (id, stock) VALUES
  (1, 5),
  (2, 0),
  (3, 1);

CREATE TABLE coupons (
  code TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  min_total INTEGER,
  expires_at TEXT
);
