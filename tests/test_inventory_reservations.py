import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path

MIGRATION = Path(__file__).resolve().parents[1] / "migrations" / "0001_inventory_reservations.sql"


class InventoryReservationMigrationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp.name) / "inventory-test.sqlite"
        self.conn = self.connect()
        self.conn.executescript("""
            CREATE TABLE orders (
                id INTEGER PRIMARY KEY,
                order_no TEXT NOT NULL UNIQUE
            );
            CREATE TABLE variants (
                id INTEGER PRIMARY KEY,
                stock INTEGER NOT NULL CHECK (stock >= 0)
            );
        """)
        self.conn.executescript(MIGRATION.read_text(encoding="utf-8"))
        self.conn.commit()

    def tearDown(self):
        self.conn.close()
        self.temp.cleanup()

    def connect(self):
        connection = sqlite3.connect(self.db_path, timeout=15, isolation_level=None)
        connection.execute("PRAGMA busy_timeout = 15000")
        return connection

    def seed(self, stock=(1,)):
        for variant_id, quantity in enumerate(stock, start=1):
            self.conn.execute(
                "INSERT INTO variants(id, stock) VALUES (?, ?)",
                (variant_id, quantity),
            )

    def reserve(self, connection, order_id, reservation_id, lines):
        connection.execute("BEGIN IMMEDIATE")
        try:
            connection.execute(
                "INSERT INTO orders(id, order_no) VALUES (?, ?)",
                (order_id, f"ORDER-{order_id}"),
            )
            connection.execute(
                "INSERT INTO inventory_reservations(reservation_id, order_id) VALUES (?, ?)",
                (reservation_id, order_id),
            )
            for variant_id, quantity in lines:
                connection.execute(
                    """INSERT INTO inventory_reservation_items
                       (reservation_id, variant_id, quantity) VALUES (?, ?, ?)""",
                    (reservation_id, variant_id, quantity),
                )
            connection.commit()
        except Exception:
            connection.rollback()
            raise

    def test_reservation_decrements_stock_once(self):
        self.seed(stock=(3,))
        self.reserve(self.conn, 1, "r-1", [(1, 2)])
        self.assertEqual(self.conn.execute("SELECT stock FROM variants WHERE id=1").fetchone()[0], 1)
        self.assertEqual(self.conn.execute(
            "SELECT state FROM inventory_reservations WHERE reservation_id='r-1'"
        ).fetchone()[0], "reserved")

    def test_insufficient_stock_aborts_without_partial_order(self):
        self.seed(stock=(1,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.reserve(self.conn, 1, "r-insufficient", [(1, 2)])
        self.assertEqual(self.conn.execute("SELECT stock FROM variants WHERE id=1").fetchone()[0], 1)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0], 0)

    def test_multi_variant_failure_rolls_back_order_and_all_stock_changes(self):
        self.seed(stock=(5, 0))
        with self.assertRaises(sqlite3.IntegrityError):
            self.reserve(self.conn, 1, "r-fail", [(1, 2), (2, 1)])
        self.assertEqual(
            self.conn.execute("SELECT id, stock FROM variants ORDER BY id").fetchall(),
            [(1, 5), (2, 0)],
        )
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0], 0)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM inventory_reservations").fetchone()[0], 0)

    def test_two_concurrent_checkouts_competing_for_last_unit(self):
        self.seed(stock=(1,))
        barrier = threading.Barrier(2)
        outcomes = []
        outcome_lock = threading.Lock()

        def checkout(order_id):
            connection = self.connect()
            try:
                barrier.wait(timeout=5)
                try:
                    self.reserve(connection, order_id, f"r-{order_id}", [(1, 1)])
                    result = "reserved"
                except sqlite3.IntegrityError:
                    connection.rollback()
                    result = "insufficient"
                with outcome_lock:
                    outcomes.append(result)
            finally:
                connection.close()

        threads = [threading.Thread(target=checkout, args=(i,)) for i in (10, 11)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
        self.assertTrue(all(not thread.is_alive() for thread in threads))
        self.assertCountEqual(outcomes, ["reserved", "insufficient"])
        self.assertEqual(self.conn.execute("SELECT stock FROM variants WHERE id=1").fetchone()[0], 0)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM inventory_reservations").fetchone()[0], 1)

    def test_release_is_idempotent_and_restores_stock_once(self):
        self.seed(stock=(4,))
        self.reserve(self.conn, 1, "r-1", [(1, 3)])
        self.conn.execute(
            "UPDATE inventory_reservations SET state='released' WHERE reservation_id='r-1' AND state='reserved'"
        )
        self.conn.execute(
            "UPDATE inventory_reservations SET state='released' WHERE reservation_id='r-1' AND state='reserved'"
        )
        self.assertEqual(self.conn.execute("SELECT stock FROM variants WHERE id=1").fetchone()[0], 4)

    def test_commit_keeps_stock_decremented_and_explicit_restock_restores_once(self):
        self.seed(stock=(4,))
        self.reserve(self.conn, 1, "r-1", [(1, 2)])
        self.conn.execute("UPDATE inventory_reservations SET state='committed' WHERE reservation_id='r-1'")
        self.assertEqual(self.conn.execute("SELECT stock FROM variants WHERE id=1").fetchone()[0], 2)
        self.conn.execute("UPDATE inventory_reservations SET state='restocked' WHERE reservation_id='r-1'")
        self.conn.execute("UPDATE inventory_reservations SET state='restocked' WHERE reservation_id='r-1'")
        self.assertEqual(self.conn.execute("SELECT stock FROM variants WHERE id=1").fetchone()[0], 4)

    def test_invalid_transitions_and_ledger_mutation_are_rejected(self):
        self.seed(stock=(2,))
        self.reserve(self.conn, 1, "r-1", [(1, 1)])
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("UPDATE inventory_reservations SET state='restocked' WHERE reservation_id='r-1'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("UPDATE inventory_reservation_items SET quantity=2 WHERE reservation_id='r-1'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("DELETE FROM inventory_reservations WHERE reservation_id='r-1'")

    def test_missing_variant_aborts_reservation(self):
        self.seed(stock=(1,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.reserve(self.conn, 1, "r-missing", [(2, 1)])
        self.assertEqual(self.conn.execute("SELECT stock FROM variants WHERE id=1").fetchone()[0], 1)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0], 0)

    def test_empty_reservation_cannot_be_committed(self):
        self.seed(stock=(1,))
        self.conn.execute("INSERT INTO orders(id, order_no) VALUES (1, 'ORDER-1')")
        self.conn.execute("INSERT INTO inventory_reservations(reservation_id, order_id) VALUES ('r-empty', 1)")
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("UPDATE inventory_reservations SET state='committed' WHERE reservation_id='r-empty'")


if __name__ == "__main__":
    unittest.main()
