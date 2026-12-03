from decimal import Decimal, ROUND_HALF_UP
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from app.auth import require_auth
from app.business_days import get_cycle_range
from app.database import db_session
from app.schemas import EntryCreate, EntryUpdate

router = APIRouter(prefix="/api/entries", tags=["entries"], dependencies=[Depends(require_auth)])


@router.get("")
def list_entries(
    client_id: Optional[int] = None,
    professional: Optional[str] = None,
    only_open: bool = False,
    reference_month: Optional[str] = None,  # YYYY-MM
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 200,
):
    with db_session() as conn:
        clauses = []
        params: list = []
        if client_id is not None:
            clauses.append("e.client_id = ?")
            params.append(client_id)
        if professional:
            clauses.append("e.professional = ?")
            params.append(professional)
        if only_open:
            clauses.append("e.invoice_id IS NULL")
        if reference_month:
            try:
                y_str, m_str = reference_month.split("-")
                y, m = int(y_str), int(m_str)
            except Exception:
                raise HTTPException(status_code=400, detail="Formato de ciclo inválido (use YYYY-MM).")

            if client_id is not None:
                cli = conn.execute("SELECT closing_day FROM clients WHERE id = ?", (client_id,)).fetchone()
                if cli:
                    c_start, c_end = get_cycle_range(y, m, cli["closing_day"])
                    clauses.append(
                        "(e.billing_month = ? OR (e.billing_month IS NULL AND e.execution_date >= ? AND e.execution_date <= ?))"
                    )
                    params.extend([reference_month, c_start.isoformat(), c_end.isoformat()])
                else:
                    clauses.append("(e.billing_month = ? OR (e.billing_month IS NULL AND substr(e.execution_date, 1, 7) = ?))")
                    params.extend([reference_month, reference_month])
            else:
                clauses.append("(e.billing_month = ? OR (e.billing_month IS NULL AND substr(e.execution_date, 1, 7) = ?))")
                params.extend([reference_month, reference_month])
        if start_date:
            clauses.append("e.execution_date >= ?")
            params.append(start_date)
        if end_date:
            clauses.append("e.execution_date <= ?")
            params.append(end_date)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        rows = conn.execute(
            f"""
            SELECT e.*, c.name AS client_name, c.color AS client_color,
                   i.status AS invoice_status, COALESCE(u.display_name, e.professional) AS professional_name
            FROM entries e
            JOIN clients c ON c.id = e.client_id
            LEFT JOIN invoices i ON i.id = e.invoice_id
            LEFT JOIN users u ON u.username = e.professional
            {where_sql}
            ORDER BY e.execution_date DESC, e.id DESC
            LIMIT ?
            """,
            tuple(params),
        ).fetchall()
        result = []
        for r in rows:
            d = dict(r)
            d["is_custom"] = bool(d["is_custom"])
            result.append(d)
        return result


@router.post("", status_code=201)
def create_entry(payload: EntryCreate):
    with db_session() as conn:
        client = conn.execute("SELECT id FROM clients WHERE id = ?", (payload.client_id,)).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")

        product_id = None if payload.is_custom else payload.product_id
        if product_id is not None:
            prod = conn.execute("SELECT id FROM products WHERE id = ?", (product_id,)).fetchone()
            if not prod:
                raise HTTPException(status_code=404, detail="Produto/serviço não encontrado.")

        billing_month = payload.billing_month.strip() if payload.billing_month else None
        prof = (payload.professional or "user1").strip().lower()
        discount_decimal = Decimal(str(payload.discount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        price_decimal = Decimal(str(payload.unit_price)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        discount = float(discount_decimal)
        total_price = float(max(Decimal("0"), (Decimal(str(payload.quantity)) * price_decimal - discount_decimal).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)))
        cur = conn.execute(
            """
            INSERT INTO entries (
                client_id, product_id, is_custom, service_name, execution_date,
                quantity, unit_price, discount, total_price, billing_month, professional, notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.client_id,
                product_id,
                1 if payload.is_custom else 0,
                payload.service_name.strip(),
                payload.execution_date,
                float(payload.quantity),
                float(price_decimal),
                discount,
                total_price,
                billing_month,
                prof,
                payload.notes.strip(),
            ),
        )
        row = conn.execute(
            """
            SELECT e.*, c.name AS client_name, c.color AS client_color,
                   COALESCE(u.display_name, e.professional) AS professional_name
            FROM entries e
            JOIN clients c ON c.id = e.client_id
            LEFT JOIN users u ON u.username = e.professional
            WHERE e.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
        d = dict(row)
        d["is_custom"] = bool(d["is_custom"])
        return d


@router.put("/{entry_id}")
def update_entry(entry_id: int, payload: EntryUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Lançamento não encontrado.")

        old_invoice_id = existing["invoice_id"]
        if old_invoice_id is not None:
            inv = conn.execute("SELECT id, status, discount FROM invoices WHERE id = ?", (old_invoice_id,)).fetchone()
            if inv and inv["status"] == "PAGA":
                raise HTTPException(status_code=400, detail="Este lançamento pertence a uma fatura já paga.")

        product_id = None if payload.is_custom else payload.product_id
        billing_month = payload.billing_month.strip() if payload.billing_month else None
        prof = (payload.professional or existing["professional"] or "user1").strip().lower()
        discount_decimal = Decimal(str(payload.discount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        price_decimal = Decimal(str(payload.unit_price)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        discount = float(discount_decimal)
        total_price = float(max(Decimal("0"), (Decimal(str(payload.quantity)) * price_decimal - discount_decimal).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)))

        # If moving billing_month or changing execution_date while in an open/closed invoice, detach from old invoice
        new_invoice_id = old_invoice_id
        if old_invoice_id is not None and (
            billing_month != existing["billing_month"] or payload.execution_date != existing["execution_date"] or payload.client_id != existing["client_id"]
        ):
            new_invoice_id = None

        conn.execute(
            """
            UPDATE entries
            SET client_id = ?, product_id = ?, is_custom = ?, service_name = ?,
                execution_date = ?, quantity = ?, unit_price = ?, discount = ?, total_price = ?,
                billing_month = ?, professional = ?, invoice_id = ?, notes = ?
            WHERE id = ?
            """,
            (
                payload.client_id,
                product_id,
                1 if payload.is_custom else 0,
                payload.service_name.strip(),
                payload.execution_date,
                float(payload.quantity),
                float(price_decimal),
                discount,
                total_price,
                billing_month,
                prof,
                new_invoice_id,
                payload.notes.strip(),
                entry_id,
            ),
        )

        # Recalculate old invoice totals if it was affected
        if old_invoice_id is not None:
            remaining = conn.execute(
                "SELECT COALESCE(SUM(total_price), 0) AS subtotal, COUNT(*) AS cnt FROM entries WHERE invoice_id = ?",
                (old_invoice_id,),
            ).fetchone()
            if remaining["cnt"] == 0:
                conn.execute("DELETE FROM invoices WHERE id = ?", (old_invoice_id,))
            else:
                inv = conn.execute("SELECT discount FROM invoices WHERE id = ?", (old_invoice_id,)).fetchone()
                new_sub = round(float(remaining["subtotal"]), 2)
                new_tot = max(0.0, round(new_sub - float(inv["discount"] or 0), 2))
                conn.execute("UPDATE invoices SET subtotal = ?, total = ? WHERE id = ?", (new_sub, new_tot, old_invoice_id))

        row = conn.execute(
            """
            SELECT e.*, c.name AS client_name, c.color AS client_color,
                   i.status AS invoice_status, COALESCE(u.display_name, e.professional) AS professional_name
            FROM entries e
            JOIN clients c ON c.id = e.client_id
            LEFT JOIN invoices i ON i.id = e.invoice_id
            LEFT JOIN users u ON u.username = e.professional
            WHERE e.id = ?
            """,
            (entry_id,),
        ).fetchone()
        d = dict(row)
        d["is_custom"] = bool(d["is_custom"])
        return d


@router.delete("/{entry_id}")
def delete_entry(entry_id: int):
    with db_session() as conn:
        existing = conn.execute("SELECT id, invoice_id FROM entries WHERE id = ?", (entry_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Lançamento não encontrado.")
        if existing["invoice_id"] is not None:
            raise HTTPException(status_code=400, detail="Remova ou cancele a fatura antes de excluir este lançamento.")
        conn.execute("DELETE FROM entries WHERE id = ?", (entry_id,))
        return {"ok": True}
