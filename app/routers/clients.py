from datetime import datetime, date
from app.debts_logic import add_months_ym
from app.business_days import get_cycle_range, get_effective_billing_date, clamp_day_to_month
from fastapi import APIRouter, Depends, HTTPException
from app.auth import require_auth
from app.business_days import get_effective_invoice_due_date, get_next_billing_info, get_previous_closed_cycle
from app.database import db_session
from app.schemas import ClientCreate, ClientUpdate

router = APIRouter(prefix="/api/clients", tags=["clients"], dependencies=[Depends(require_auth)])


def auto_close_past_due_cycles(conn, client_row) -> None:
    prev = get_previous_closed_cycle(client_row["closing_day"])
    past_entries = conn.execute(
        """
        SELECT * FROM entries
        WHERE client_id = ? AND invoice_id IS NULL
          AND (
            (billing_month IS NOT NULL AND billing_month <= ?)
            OR (billing_month IS NULL AND execution_date <= ?)
          )
        ORDER BY execution_date ASC, id ASC
        """,
        (client_row["id"], prev["reference_month"], prev["cycle_end"]),
    ).fetchall()

    if not past_entries:
        return

    groups = {}
    for entry in past_entries:
        if entry["billing_month"]:
            month = entry["billing_month"]
        else:
            day = date.fromisoformat(entry["execution_date"])
            month = day.strftime("%Y-%m")
            if day >= clamp_day_to_month(day.year, day.month, client_row["closing_day"]):
                month = add_months_ym(month, 1)
        groups.setdefault(month, []).append(entry)
    for month, entries in groups.items():
        year, number = map(int, month.split("-"))
        start, end = get_cycle_range(year, number, client_row["closing_day"])
        due = get_effective_billing_date(year, number, client_row["closing_day"])["effective_date"]
        subtotal = round(sum(float(entry["total_price"]) for entry in entries), 2)
        conn.execute("BEGIN IMMEDIATE")
        ids = [entry["id"] for entry in entries]
        placeholders = ",".join("?" for _ in ids)
        current = conn.execute(f"SELECT id, total_price FROM entries WHERE invoice_id IS NULL AND id IN ({placeholders})", ids).fetchall()
        if not current:
            conn.commit()
            continue
        subtotal = round(sum(float(entry["total_price"]) for entry in current), 2)
        cur = conn.execute("""INSERT INTO invoices (client_id, reference_month, cycle_start, cycle_end, due_date, subtotal, discount, total, status, notes)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'FECHADA', 'Fechamento automático do ciclo')""",
            (client_row["id"], month, start.isoformat(), end.isoformat(), due, subtotal, subtotal))
        ids = [entry["id"] for entry in current]
        placeholders = ",".join("?" for _ in ids)
        conn.execute(f"UPDATE entries SET invoice_id = ? WHERE invoice_id IS NULL AND id IN ({placeholders})", (cur.lastrowid, *ids))
        conn.commit()


def _enrich_client(conn, row) -> dict:
    auto_close_past_due_cycles(conn, row)
    item = dict(row)
    item["active"] = bool(item["active"])
    billing = get_next_billing_info(item["closing_day"])
    item["next_billing"] = billing

    open_stats = conn.execute(
        """
        SELECT COALESCE(SUM(total_price), 0) AS open_total, COUNT(*) AS open_count
        FROM entries
        WHERE client_id = ? AND invoice_id IS NULL
        """,
        (item["id"],),
    ).fetchone()
    item["open_total"] = round(float(open_stats["open_total"]), 2)
    item["open_count"] = int(open_stats["open_count"])

    pending_invs = conn.execute(
        """
        SELECT id, total, due_date
        FROM invoices
        WHERE client_id = ? AND status IN ('ABERTA', 'FECHADA')
        ORDER BY id DESC
        """,
        (item["id"],),
    ).fetchall()
    item["pending_total"] = round(sum(float(i["total"]) for i in pending_invs), 2)
    item["pending_count"] = len(pending_invs)
    item["latest_pending_invoice_id"] = pending_invs[0]["id"] if pending_invs else None
    item["latest_pending_due_date"] = (
        get_effective_invoice_due_date(pending_invs[0]["due_date"]) if pending_invs else None
    )
    return item


@router.get("")
def list_clients(include_inactive: bool = False):
    with db_session() as conn:
        query = "SELECT * FROM clients"
        if not include_inactive:
            query += " WHERE active = 1"
        query += " ORDER BY name COLLATE NOCASE ASC"
        rows = conn.execute(query).fetchall()
        return [_enrich_client(conn, r) for r in rows]


@router.post("", status_code=201)
def create_client(payload: ClientCreate):
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO clients (name, company_name, document, email, phone, closing_day, color, notes, active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.name.strip(),
                payload.company_name.strip(),
                payload.document.strip(),
                payload.email.strip(),
                payload.phone.strip(),
                payload.closing_day,
                (payload.color or "#0071e3").strip(),
                payload.notes.strip(),
                1 if payload.active else 0,
            ),
        )
        row = conn.execute("SELECT * FROM clients WHERE id = ?", (cur.lastrowid,)).fetchone()
        conn.commit()
        return _enrich_client(conn, row)


@router.put("/{client_id}")
def update_client(client_id: int, payload: ClientUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM clients WHERE id = ?", (client_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")
        conn.execute(
            """
            UPDATE clients
            SET name = ?, company_name = ?, document = ?, email = ?, phone = ?, closing_day = ?, color = ?, notes = ?, active = ?
            WHERE id = ?
            """,
            (
                payload.name.strip(),
                payload.company_name.strip(),
                payload.document.strip(),
                payload.email.strip(),
                payload.phone.strip(),
                payload.closing_day,
                (payload.color or "#0071e3").strip(),
                payload.notes.strip(),
                1 if payload.active else 0,
                client_id,
            ),
        )
        row = conn.execute("SELECT * FROM clients WHERE id = ?", (client_id,)).fetchone()
        conn.commit()
        return _enrich_client(conn, row)


@router.post("/{client_id}/pay-pending")
def pay_pending_invoices(client_id: int):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM clients WHERE id = ?", (client_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        pending = conn.execute(
            "SELECT id, due_date FROM invoices WHERE client_id = ? AND status IN ('ABERTA', 'FECHADA')",
            (client_id,),
        ).fetchall()
        holidays_cache: dict[int, dict[str, str]] = {}
        payments = [
            (now_str, get_effective_invoice_due_date(row["due_date"], holidays_cache), row["id"])
            for row in pending
        ]
        conn.executemany(
            """
            UPDATE invoices
            SET status = 'PAGA', paid_at = COALESCE(paid_at, ?), due_date = ?
            WHERE id = ? AND status IN ('ABERTA', 'FECHADA')
            """,
            payments,
        )
        conn.commit()
        return _enrich_client(conn, existing)


@router.delete("/{client_id}")
def delete_client(client_id: int):
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM clients WHERE id = ?", (client_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")
        conn.execute("DELETE FROM clients WHERE id = ?", (client_id,))
        return {"ok": True}
