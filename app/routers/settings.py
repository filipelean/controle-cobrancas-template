from datetime import date
from fastapi import APIRouter, Depends, HTTPException
from app.auth import require_auth
from app.money import invoice_shares
from app.business_days import get_next_billing_info
from app.database import db_session
from app.routers.clients import auto_close_past_due_cycles
from app.schemas import CustomHolidayCreate, SettingsUpdate

router = APIRouter(prefix="/api", tags=["settings"], dependencies=[Depends(require_auth)])


@router.get("/dashboard")
def get_dashboard():
    today = date.today()
    month_prefix = today.strftime("%Y-%m")

    with db_session() as conn:
        clients = conn.execute("SELECT * FROM clients WHERE active = 1 ORDER BY name COLLATE NOCASE ASC").fetchall()
        for c in clients:
            auto_close_past_due_cycles(conn, c)

        open_row = conn.execute(
            "SELECT COALESCE(SUM(total_price), 0) AS total, COUNT(*) AS cnt FROM entries WHERE invoice_id IS NULL"
        ).fetchone()
        month_entries_row = conn.execute(
            "SELECT COALESCE(SUM(total_price), 0) AS total, COUNT(*) AS cnt FROM entries WHERE substr(execution_date, 1, 7) = ?",
            (month_prefix,),
        ).fetchone()
        paid_row = conn.execute(
            "SELECT COALESCE(SUM(total), 0) AS total, COUNT(*) AS cnt FROM invoices WHERE status = 'PAGA' AND substr(paid_at, 1, 7) = ?",
            (month_prefix,),
        ).fetchone()
        pending_inv_row = conn.execute(
            "SELECT COALESCE(SUM(total), 0) AS total, COUNT(*) AS cnt FROM invoices WHERE status IN ('ABERTA', 'FECHADA')"
        ).fetchone()

        clients = conn.execute("SELECT * FROM clients WHERE active = 1 ORDER BY name COLLATE NOCASE ASC").fetchall()
        upcoming = []
        for c in clients:
            info = get_next_billing_info(c["closing_day"], today=today)
            c_open = conn.execute(
                "SELECT COALESCE(SUM(total_price), 0) AS total, COUNT(*) AS cnt FROM entries WHERE client_id = ? AND invoice_id IS NULL",
                (c["id"],),
            ).fetchone()
            c_pend = conn.execute(
                "SELECT COALESCE(SUM(total), 0) AS total, COUNT(*) AS cnt FROM invoices WHERE client_id = ? AND status IN ('ABERTA', 'FECHADA')",
                (c["id"],),
            ).fetchone()
            upcoming.append(
                {
                    "client_id": c["id"],
                    "client_name": c["name"],
                    "client_color": c["color"] if "color" in c.keys() else "#0071e3",
                    "closing_day": c["closing_day"],
                    "open_total": round(float(c_open["total"]), 2),
                    "open_count": int(c_open["cnt"]),
                    "pending_total": round(float(c_pend["total"]), 2),
                    "pending_count": int(c_pend["cnt"]),
                    **info,
                }
            )
        upcoming.sort(key=lambda x: x["effective_date"])

        recent_entries = conn.execute(
            """
            SELECT e.*, c.name AS client_name, c.color AS client_color,
                   COALESCE(u.display_name, e.professional) AS professional_name
            FROM entries e
            JOIN clients c ON c.id = e.client_id
            LEFT JOIN users u ON u.username = e.professional
            ORDER BY e.execution_date DESC, e.id DESC
            LIMIT 50
            """
        ).fetchall()

        users = conn.execute("SELECT username, display_name FROM users WHERE active = 1 ORDER BY id ASC").fetchall()
        by_professional = []
        for u in users:
            uname = u["username"]
            p_open = conn.execute(
                "SELECT COALESCE(SUM(total_price), 0) AS total, COUNT(*) AS cnt FROM entries WHERE professional = ? AND invoice_id IS NULL",
                (uname,),
            ).fetchone()
            p_month = conn.execute(
                "SELECT COALESCE(SUM(total_price), 0) AS total, COUNT(*) AS cnt FROM entries WHERE professional = ? AND substr(execution_date, 1, 7) = ?",
                (uname, month_prefix),
            ).fetchone()
            paid_invoices = conn.execute(
                "SELECT id, total FROM invoices WHERE status = 'PAGA' AND substr(paid_at, 1, 7) = ?",
                (month_prefix,),
            ).fetchall()
            p_paid = sum(invoice_shares(conn, inv["id"], inv["total"]).get(uname, 0) for inv in paid_invoices) / 100
            by_professional.append(
                {
                    "username": uname,
                    "display_name": u["display_name"],
                    "open_total": round(float(p_open["total"]), 2),
                    "open_count": int(p_open["cnt"]),
                    "month_total": round(float(p_month["total"]), 2),
                    "month_count": int(p_month["cnt"]),
                    "paid_month_total": p_paid,
                }
            )

        return {
            "summary": {
                "open_total": round(float(open_row["total"]), 2),
                "open_count": int(open_row["cnt"]),
                "month_total": round(float(month_entries_row["total"]), 2),
                "month_count": int(month_entries_row["cnt"]),
                "paid_month_total": round(float(paid_row["total"]), 2),
                "pending_invoices_total": round(float(pending_inv_row["total"]), 2),
                "pending_invoices_count": int(pending_inv_row["cnt"]),
            },
            "by_professional": by_professional,
            "upcoming_billings": upcoming,
            "recent_entries": [{**dict(r), "is_custom": bool(r["is_custom"])} for r in recent_entries],
        }


@router.get("/settings")
def get_settings():
    with db_session() as conn:
        row = conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()
        holidays = conn.execute("SELECT * FROM custom_holidays ORDER BY date ASC").fetchall()
        return {
            "company": dict(row) if row else {},
            "custom_holidays": [dict(h) for h in holidays],
        }


@router.put("/settings")
def update_settings(payload: SettingsUpdate):
    with db_session() as conn:
        conn.execute(
            """
            UPDATE settings
            SET company_name = ?, cnpj = ?, owner_name = ?, email = ?, phone = ?,
                pix_key = ?, pix_info = ?, bank_info = ?, pdf_footer = ?
            WHERE id = 1
            """,
            (
                payload.company_name.strip(),
                payload.cnpj.strip(),
                payload.owner_name.strip(),
                payload.email.strip(),
                payload.phone.strip(),
                payload.pix_key.strip(),
                payload.pix_info.strip(),
                payload.bank_info.strip(),
                payload.pdf_footer.strip(),
            ),
        )
        row = conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()
        return dict(row)


@router.post("/holidays", status_code=201)
def create_custom_holiday(payload: CustomHolidayCreate):
    with db_session() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO custom_holidays (date, description) VALUES (?, ?)",
                (payload.date.strip(), payload.description.strip()),
            )
        except Exception:
            raise HTTPException(status_code=400, detail="Já existe um feriado cadastrado para esta data.")
        row = conn.execute("SELECT * FROM custom_holidays WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(row)


@router.delete("/holidays/{holiday_id}")
def delete_custom_holiday(holiday_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM custom_holidays WHERE id = ?", (holiday_id,))
        return {"ok": True}
