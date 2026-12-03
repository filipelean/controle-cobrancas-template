from datetime import date, datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Response
from app.auth import require_auth
from app.business_days import get_due_date_info, get_effective_invoice_due_date, get_next_billing_info
from app.database import db_session
from app.pdf_generator import generate_invoice_pdf, generate_professional_report_pdf
from app.schemas import InvoiceGenerateRequest, InvoiceStatusUpdate

router = APIRouter(prefix="/api/invoices", tags=["invoices"], dependencies=[Depends(require_auth)])


def _enrich_invoice(conn, row) -> dict:
    inv = dict(row)
    inv["nf_issued"] = bool(inv["nf_issued"])
    entries = conn.execute(
        "SELECT * FROM entries WHERE invoice_id = ? ORDER BY execution_date ASC, id ASC",
        (inv["id"],),
    ).fetchall()
    inv["entries"] = [{**dict(e), "is_custom": bool(e["is_custom"])} for e in entries]
    inv["entries_count"] = len(entries)
    return inv


@router.get("")
def list_invoices(client_id: Optional[int] = None, status: Optional[str] = None):
    holidays_cache: dict[int, dict[str, str]] = {}
    with db_session() as conn:
        clauses = []
        params: list = []
        if client_id is not None:
            clauses.append("i.client_id = ?")
            params.append(client_id)
        if status:
            clauses.append("i.status = ?")
            params.append(status)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT i.*, c.name AS client_name, c.company_name AS client_company, c.color AS client_color
            FROM invoices i
            JOIN clients c ON c.id = i.client_id
            {where_sql}
            ORDER BY i.id DESC
            """,
            tuple(params),
        ).fetchall()
        invoices = [_enrich_invoice(conn, row) for row in rows]
        for invoice in invoices:
            if invoice["status"] in ("ABERTA", "FECHADA"):
                invoice["due_date"] = get_effective_invoice_due_date(invoice["due_date"], holidays_cache)
        return invoices


@router.get("/preview")
def preview_closing(
    client_id: int,
    cycle_start: Optional[str] = None,
    cycle_end: Optional[str] = None,
    include_all_open: bool = False,
    professional: Optional[str] = None,
):
    with db_session() as conn:
        client = conn.execute("SELECT * FROM clients WHERE id = ?", (client_id,)).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")

        billing = get_next_billing_info(client["closing_day"])
        start = cycle_start or billing["cycle_start"]
        end = cycle_end or billing["cycle_end"]

        prof_clause = " AND e.professional = ?" if professional else ""
        prof_params = (professional,) if professional else ()

        if include_all_open:
            rows = conn.execute(
                f"""
                SELECT e.*, COALESCE(u.display_name, e.professional) AS professional_name
                FROM entries e
                LEFT JOIN users u ON u.username = e.professional
                WHERE e.client_id = ? AND e.invoice_id IS NULL{prof_clause}
                ORDER BY e.execution_date ASC, e.id ASC
                """,
                (client_id, *prof_params),
            ).fetchall()
        else:
            rows = conn.execute(
                f"""
                SELECT e.*, COALESCE(u.display_name, e.professional) AS professional_name
                FROM entries e
                LEFT JOIN users u ON u.username = e.professional
                WHERE e.client_id = ? AND e.invoice_id IS NULL
                  AND e.execution_date >= ? AND e.execution_date <= ?{prof_clause}
                ORDER BY e.execution_date ASC, e.id ASC
                """,
                (client_id, start, end, *prof_params),
            ).fetchall()

        items = [{**dict(r), "is_custom": bool(r["is_custom"])} for r in rows]
        subtotal = round(sum(float(i["total_price"]) for i in items), 2)
        return {
            "client": dict(client),
            "next_billing": billing,
            "cycle_start": start,
            "cycle_end": end,
            "entries": items,
            "subtotal": subtotal,
        }


@router.post("", status_code=201)
def generate_invoice(payload: InvoiceGenerateRequest):
    with db_session() as conn:
        client = conn.execute("SELECT * FROM clients WHERE id = ?", (payload.client_id,)).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")

        if payload.due_date:
            try:
                scheduled_date = date.fromisoformat(payload.due_date)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Informe uma data de vencimento válida.") from exc
            due_date = get_due_date_info(scheduled_date)["effective_date"]
        else:
            due_date = get_next_billing_info(client["closing_day"])["effective_date"]
        conn.execute("BEGIN IMMEDIATE")
        if payload.entry_ids:
            placeholders = ",".join("?" for _ in payload.entry_ids)
            rows = conn.execute(
                f"""
                SELECT * FROM entries
                WHERE client_id = ? AND invoice_id IS NULL AND id IN ({placeholders})
                ORDER BY execution_date ASC, id ASC
                """,
                (payload.client_id, *payload.entry_ids),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT * FROM entries
                WHERE client_id = ? AND invoice_id IS NULL
                  AND execution_date >= ? AND execution_date <= ?
                ORDER BY execution_date ASC, id ASC
                """,
                (payload.client_id, payload.cycle_start, payload.cycle_end),
            ).fetchall()

        if not rows or (payload.entry_ids and len(rows) != len(set(payload.entry_ids))):
            raise HTTPException(status_code=400, detail="Os lançamentos mudaram ou já foram faturados. Atualize a prévia.")

        subtotal = round(sum(float(r["total_price"]) for r in rows), 2)
        discount = round(float(payload.discount), 2)
        total = max(0.0, round(subtotal - discount, 2))

        ref_month = payload.reference_month or date.today().strftime("%Y-%m")

        cur = conn.execute(
            """
            INSERT INTO invoices (
                client_id, reference_month, cycle_start, cycle_end, due_date,
                subtotal, discount, total, status, professional, notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'FECHADA', ?, ?)
            """,
            (
                payload.client_id,
                ref_month,
                payload.cycle_start,
                payload.cycle_end,
                due_date,
                subtotal,
                discount,
                total,
                payload.professional or None,
                payload.notes.strip(),
            ),
        )
        invoice_id = cur.lastrowid

        entry_ids = [r["id"] for r in rows]
        placeholders = ",".join("?" for _ in entry_ids)
        conn.execute(
            f"UPDATE entries SET invoice_id = ? WHERE id IN ({placeholders})",
            (invoice_id, *entry_ids),
        )

        inv_row = conn.execute(
            """
            SELECT i.*, c.name AS client_name, c.company_name AS client_company, c.color AS client_color
            FROM invoices i
            JOIN clients c ON c.id = i.client_id
            WHERE i.id = ?
            """,
            (invoice_id,),
        ).fetchone()
        return _enrich_invoice(conn, inv_row)


@router.patch("/{invoice_id}/status")
def update_invoice_status(invoice_id: int, payload: InvoiceStatusUpdate):
    with db_session() as conn:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Fatura não encontrada.")

        paid_at = inv["paid_at"]
        effective_due_date = inv["due_date"]
        if inv["status"] in ("ABERTA", "FECHADA") or payload.status in ("ABERTA", "FECHADA"):
            effective_due_date = get_effective_invoice_due_date(effective_due_date)
        if payload.status == "PAGA" and not paid_at:
            paid_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        elif payload.status != "PAGA":
            paid_at = None

        discount = float(inv["discount"]) if payload.discount is None else round(float(payload.discount), 2)
        total = max(0.0, round(float(inv["subtotal"]) - discount, 2))
        notes = inv["notes"] if payload.notes is None else payload.notes.strip()

        conn.execute(
            """
            UPDATE invoices
            SET status = ?, discount = ?, total = ?, notes = ?, paid_at = ?, due_date = ?
            WHERE id = ?
            """,
            (
                payload.status, discount, total, notes, paid_at,
                effective_due_date if payload.status == "PAGA" else inv["due_date"], invoice_id,
            ),
        )

        if payload.status == "CANCELADA":
            conn.execute("UPDATE entries SET invoice_id = NULL WHERE invoice_id = ?", (invoice_id,))

        updated = conn.execute(
            """
            SELECT i.*, c.name AS client_name, c.company_name AS client_company, c.color AS client_color
            FROM invoices i
            JOIN clients c ON c.id = i.client_id
            WHERE i.id = ?
            """,
            (invoice_id,),
        ).fetchone()
        result = _enrich_invoice(conn, updated)
        if payload.status in ("ABERTA", "FECHADA"):
            result["due_date"] = effective_due_date
        return result


@router.delete("/{invoice_id}")
def delete_invoice(invoice_id: int):
    with db_session() as conn:
        inv = conn.execute("SELECT id, status FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Fatura não encontrada.")
        if inv["status"] == "PAGA":
            raise HTTPException(status_code=400, detail="Faturas pagas não podem ser excluídas.")
        conn.execute("UPDATE entries SET invoice_id = NULL WHERE invoice_id = ?", (invoice_id,))
        conn.execute("DELETE FROM invoices WHERE id = ?", (invoice_id,))
        return {"ok": True}


@router.get("/professional-report/pdf")
def download_professional_report_pdf(
    professional: str,
    reference_month: Optional[str] = None,
    client_id: Optional[int] = None,
):
    with db_session() as conn:
        user_row = conn.execute(
            "SELECT username, display_name FROM users WHERE lower(username) = ?",
            (professional.strip().lower(),),
        ).fetchone()
        prof_key = user_row["username"] if user_row else professional.strip().lower()
        prof_name = user_row["display_name"] if user_row else professional.capitalize()

        clauses = ["e.professional = ?"]
        params: list = [prof_key]
        if reference_month:
            clauses.append("(e.billing_month = ? OR (e.billing_month IS NULL AND substr(e.execution_date, 1, 7) = ?))")
            params.extend([reference_month, reference_month])
        if client_id is not None:
            clauses.append("e.client_id = ?")
            params.append(client_id)

        rows = conn.execute(
            f"""
            SELECT e.*, c.name AS client_name
            FROM entries e
            JOIN clients c ON c.id = e.client_id
            WHERE {' AND '.join(clauses)}
            ORDER BY e.execution_date ASC, e.id ASC
            """,
            tuple(params),
        ).fetchall()
        settings = conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()

        pdf_bytes = generate_professional_report_pdf(
            prof_name=prof_name,
            reference_month=reference_month or "Todos",
            entries=[dict(r) for r in rows],
            settings=dict(settings) if settings else {},
        )
        filename = f"Profissional-{prof_name}-{reference_month or 'Geral'}.pdf"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'inline; filename="{filename}"'},
        )


@router.get("/{invoice_id}/pdf")
def download_invoice_pdf(invoice_id: int):
    with db_session() as conn:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Fatura não encontrada.")
        client = conn.execute("SELECT * FROM clients WHERE id = ?", (inv["client_id"],)).fetchone()
        entries = conn.execute(
            """
            SELECT e.*, COALESCE(u.display_name, e.professional) AS professional_name
            FROM entries e
            LEFT JOIN users u ON u.username = e.professional
            WHERE e.invoice_id = ?
            ORDER BY e.execution_date ASC, e.id ASC
            """,
            (invoice_id,),
        ).fetchall()
        settings = conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()

        invoice = dict(inv)
        if invoice["status"] in ("ABERTA", "FECHADA"):
            invoice["due_date"] = get_effective_invoice_due_date(invoice["due_date"])
        pdf_bytes = generate_invoice_pdf(
            invoice,
            dict(client),
            [dict(e) for e in entries],
            dict(settings) if settings else {},
        )

        safe_name = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in (client["name"] or "cliente")).strip("-")
        filename = f"Relatorio-{invoice_id:04d}-{safe_name}.pdf"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'inline; filename="{filename}"'},
        )
