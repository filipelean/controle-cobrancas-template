import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path(os.environ.get("DB_PATH", "/app/data/app.db"))


def get_db_path() -> Path:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    return DB_PATH


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(get_db_path()), check_same_thread=False, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


@contextmanager
def db_session():
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS clients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                company_name TEXT DEFAULT '',
                document TEXT DEFAULT '',
                email TEXT DEFAULT '',
                phone TEXT DEFAULT '',
                closing_day INTEGER NOT NULL DEFAULT 15 CHECK (closing_day >= 1 AND closing_day <= 31),
                color TEXT NOT NULL DEFAULT '#0071e3',
                notes TEXT DEFAULT '',
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                description TEXT DEFAULT '',
                default_price REAL NOT NULL DEFAULT 0.0,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE TABLE IF NOT EXISTS invoices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_id INTEGER NOT NULL,
                reference_month TEXT NOT NULL,
                cycle_start TEXT NOT NULL,
                cycle_end TEXT NOT NULL,
                due_date TEXT NOT NULL,
                subtotal REAL NOT NULL DEFAULT 0.0,
                discount REAL NOT NULL DEFAULT 0.0,
                total REAL NOT NULL DEFAULT 0.0,
                status TEXT NOT NULL DEFAULT 'ABERTA' CHECK (status IN ('ABERTA', 'FECHADA', 'PAGA', 'CANCELADA')),
                nf_issued INTEGER NOT NULL DEFAULT 0,
                notes TEXT DEFAULT '',
                paid_at TEXT DEFAULT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS entries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_id INTEGER NOT NULL,
                product_id INTEGER DEFAULT NULL,
                invoice_id INTEGER DEFAULT NULL,
                is_custom INTEGER NOT NULL DEFAULT 0,
                service_name TEXT NOT NULL,
                execution_date TEXT NOT NULL,
                quantity REAL NOT NULL DEFAULT 1.0,
                unit_price REAL NOT NULL DEFAULT 0.0,
                discount REAL NOT NULL DEFAULT 0.0,
                total_price REAL NOT NULL DEFAULT 0.0,
                billing_month TEXT DEFAULT NULL,
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
                FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
                FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS custom_holidays (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS holiday_cache (
                year INTEGER PRIMARY KEY,
                payload TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE TABLE IF NOT EXISTS settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                company_name TEXT NOT NULL DEFAULT 'Minha Empresa',
                cnpj TEXT DEFAULT '',
                owner_name TEXT DEFAULT '',
                email TEXT DEFAULT '',
                phone TEXT DEFAULT '',
                pix_key TEXT DEFAULT '',
                pix_info TEXT DEFAULT '',
                bank_info TEXT DEFAULT '',
                pdf_footer TEXT DEFAULT 'Obrigado pela confiança! Qualquer dúvida estamos à disposição.'
            );

            INSERT OR IGNORE INTO settings (id, company_name) VALUES (1, 'Minha Empresa');

            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                password TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1
            );



            CREATE TABLE IF NOT EXISTS cards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                owner TEXT NOT NULL DEFAULT 'user1',
                due_day INTEGER NOT NULL DEFAULT 10 CHECK (due_day >= 1 AND due_day <= 31),
                color TEXT NOT NULL DEFAULT '#5856d6',
                image_url TEXT DEFAULT '',
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE TABLE IF NOT EXISTS debts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                description TEXT NOT NULL,
                reason TEXT DEFAULT '',
                responsible TEXT NOT NULL DEFAULT 'user1' CHECK (responsible IN ('user1', 'user2', 'shared')),
                debt_type TEXT NOT NULL DEFAULT 'FIXED' CHECK (debt_type IN ('FIXED', 'INSTALLMENT')),
                amount REAL NOT NULL DEFAULT 0.0,
                total_installments INTEGER NOT NULL DEFAULT 1,
                starting_installment INTEGER NOT NULL DEFAULT 1,
                start_month TEXT NOT NULL,
                due_day INTEGER NOT NULL DEFAULT 10 CHECK (due_day >= 1 AND due_day <= 31),
                card_id INTEGER DEFAULT NULL,
                is_reimbursable INTEGER NOT NULL DEFAULT 0,
                reimburse_client_id INTEGER DEFAULT NULL,
                reimburse_payer_name TEXT DEFAULT '',
                reimburse_all_installments INTEGER NOT NULL DEFAULT 1,
                reimbursed INTEGER NOT NULL DEFAULT 0,
                reimbursed_at TEXT DEFAULT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (card_id) REFERENCES cards(id) ON DELETE SET NULL,
                FOREIGN KEY (reimburse_client_id) REFERENCES clients(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS debt_payments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                debt_id INTEGER NOT NULL,
                month TEXT NOT NULL,
                paid INTEGER NOT NULL DEFAULT 1,
                paid_at TEXT DEFAULT NULL,
                FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE,
                UNIQUE(debt_id, month)
            );

            CREATE TABLE IF NOT EXISTS card_payments (
                card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE RESTRICT,
                month TEXT NOT NULL,
                paid_at TEXT NOT NULL,
                total_cents INTEGER NOT NULL,
                user1_cents INTEGER NOT NULL,
                user2_cents INTEGER NOT NULL,
                PRIMARY KEY (card_id, month),
                CHECK (total_cents = user1_cents + user2_cents)
            );
            """
        )
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(entries)").fetchall()}
        if "discount" not in cols:
            conn.execute("ALTER TABLE entries ADD COLUMN discount REAL NOT NULL DEFAULT 0.0")
        if "billing_month" not in cols:
            conn.execute("ALTER TABLE entries ADD COLUMN billing_month TEXT DEFAULT NULL")
        if "professional" not in cols:
            conn.execute("ALTER TABLE entries ADD COLUMN professional TEXT NOT NULL DEFAULT 'user1'")
        inv_cols = {r["name"] for r in conn.execute("PRAGMA table_info(invoices)").fetchall()}
        if "professional" not in inv_cols:
            conn.execute("ALTER TABLE invoices ADD COLUMN professional TEXT DEFAULT NULL")
        client_cols = {r["name"] for r in conn.execute("PRAGMA table_info(clients)").fetchall()}
        if "color" not in client_cols:
            conn.execute("ALTER TABLE clients ADD COLUMN color TEXT NOT NULL DEFAULT '#0071e3'")
        card_cols = {r["name"] for r in conn.execute("PRAGMA table_info(cards)").fetchall()}
        if "image_url" not in card_cols:
            conn.execute("ALTER TABLE cards ADD COLUMN image_url TEXT DEFAULT ''")
        debt_cols = {r["name"] for r in conn.execute("PRAGMA table_info(debts)").fetchall()}
        if "reimburse_all_installments" not in debt_cols:
            conn.execute("ALTER TABLE debts ADD COLUMN reimburse_all_installments INTEGER NOT NULL DEFAULT 1")
        conn.execute("""CREATE TABLE IF NOT EXISTS debt_reimbursements (
            debt_id INTEGER NOT NULL, month TEXT NOT NULL, amount REAL NOT NULL,
            responsible TEXT NOT NULL, received_at TEXT NOT NULL,
            PRIMARY KEY (debt_id, month), FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE
        )""")
        from app.auth import hash_password
        u1_pw = os.environ.get("USER1_PASSWORD", "demo123")
        u2_pw = os.environ.get("USER2_PASSWORD", "demo123")
        conn.execute("INSERT OR IGNORE INTO users (username, display_name, password) VALUES (?, ?, ?)", ("user1", "Pessoa 1", hash_password(u1_pw)))
        conn.execute("INSERT OR IGNORE INTO users (username, display_name, password) VALUES (?, ?, ?)", ("user2", "Pessoa 2", hash_password(u2_pw)))
        for user in conn.execute("SELECT id, password FROM users").fetchall():
            if not user["password"].startswith("pbkdf2_sha256$"):
                conn.execute("UPDATE users SET password = ? WHERE id = ?", (hash_password(user["password"]), user["id"]))
        conn.execute("""CREATE TABLE IF NOT EXISTS debt_fixed_history (
            debt_id INTEGER NOT NULL, effective_month TEXT NOT NULL,
            amount REAL NOT NULL, responsible TEXT NOT NULL,
            PRIMARY KEY (debt_id, effective_month),
            FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE
        )""")
        conn.execute("""INSERT OR IGNORE INTO debt_fixed_history (debt_id, effective_month, amount, responsible)
                     SELECT id, start_month, amount, responsible FROM debts WHERE debt_type = 'FIXED'""")
        payment_cols = {r["name"] for r in conn.execute("PRAGMA table_info(debt_payments)")}
        if "amount" not in payment_cols:
            conn.execute("ALTER TABLE debt_payments ADD COLUMN amount REAL")
            conn.execute("ALTER TABLE debt_payments ADD COLUMN responsible TEXT")
            conn.execute("""UPDATE debt_payments SET amount = (SELECT amount FROM debts WHERE id = debt_id),
                         responsible = (SELECT responsible FROM debts WHERE id = debt_id) WHERE paid = 1""")
        # Existing reimbursement confirmations represented the entire debt.
        from app.debts_logic import add_months_ym
        legacy = conn.execute("SELECT * FROM debts WHERE reimbursed = 1 AND reimbursed_at IS NOT NULL").fetchall()
        for debt in legacy:
            count = (debt["total_installments"] - debt["starting_installment"] + 1
                     if debt["debt_type"] == "INSTALLMENT" and debt["reimburse_all_installments"] else 1)
            for offset in range(count):
                conn.execute("INSERT OR IGNORE INTO debt_reimbursements VALUES (?, ?, ?, ?, ?)",
                    (debt["id"], add_months_ym(debt["start_month"], offset), debt["amount"], debt["responsible"], debt["reimbursed_at"]))
        conn.execute("UPDATE debts SET reimbursed = 0 WHERE reimbursed = 1")

