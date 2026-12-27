CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  order_no TEXT NOT NULL UNIQUE
);

CREATE TABLE variants (
  id INTEGER PRIMARY KEY,
  stock INTEGER NOT NULL CHECK (stock >= 0)
);

INSERT INTO variants (id, stock) VALUES
  (1, 5),
  (2, 0),
  (3, 1);
