from datetime import date, datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Response
from app.auth import require_auth
from app.business_days import get_effective_billing_date
from app.money import cents, invoice_shares
from app.database import db_session
from app.debts_logic import add_months_ym, expand_debt_for_month, get_debt_end_month
from app.pdf_generator import generate_reimbursement_pdf
from app.schemas import CardCreate, CardPayment, CardUpdate, DebtCreate, DebtTogglePay, DebtUpdate

router = APIRouter(prefix="/api", tags=["debts"], dependencies=[Depends(require_auth)])


def _due_month(month: str | None) -> date:
    if month is None:
        return date.today().replace(day=1)
    try:
        target = date.fromisoformat(f"{month}-01")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Informe o mês no formato AAAA-MM.") from exc
    if target.isoformat()[:7] != month:
        raise HTTPException(status_code=400, detail="Informe o mês no formato AAAA-MM.")
    return target


def _fetch_all_debts(conn) -> list[dict]:
    rows = conn.execute(
        """
        SELECT d.*,
               ca.name AS card_name, ca.owner AS card_owner, ca.image_url AS card_image_url,
               COALESCE(cu.display_name, ca.owner) AS card_owner_name,
               cl.name AS reimburse_client_name
        FROM debts d
        LEFT JOIN cards ca ON ca.id = d.card_id
        LEFT JOIN users cu ON cu.username = ca.owner
        LEFT JOIN clients cl ON cl.id = d.reimburse_client_id
        ORDER BY d.due_day ASC, d.id DESC
        """
    ).fetchall()
    debts = [dict(r) for r in rows]
    reimbursements = conn.execute("SELECT debt_id, month FROM debt_reimbursements").fetchall()
    by_debt = {}
    for item in reimbursements:
        by_debt.setdefault(item["debt_id"], set()).add(item["month"])
    versions = {}
    for row in conn.execute("SELECT debt_id, effective_month, amount, responsible FROM debt_fixed_history ORDER BY effective_month"):
        versions.setdefault(row["debt_id"], []).append(dict(row))
    for debt in debts:
        debt["reimbursed_months"] = sorted(by_debt.get(debt["id"], set()))
        debt["fixed_history"] = versions.get(debt["id"], [])
    return debts


def _fetch_paid_set(conn, month: Optional[str] = None) -> set[tuple[int, str]]:
    if month:
        rows = conn.execute(
            "SELECT debt_id, month FROM debt_payments WHERE paid = 1 AND month = ?", (month,)
        ).fetchall()
    else:
        rows = conn.execute("SELECT debt_id, month FROM debt_payments WHERE paid = 1").fetchall()
    return {(r["debt_id"], r["month"]) for r in rows}


def _match_filters(occ: dict, responsible: Optional[str], card_id: Optional[int], only_reimbursable: bool) -> bool:
    if responsible and responsible != "all":
        if occ["responsible"] != responsible and occ["responsible"] != "shared":
            return False
    if card_id is not None and occ.get("card_id") != card_id:
        return False
    if only_reimbursable and not occ.get("is_reimbursable"):
        return False
    return True


def _occ_amount_for_resp(occ: dict, responsible: Optional[str]) -> float:
    if responsible == "user1":
        return float(occ["user1_share"])
    if responsible == "user2":
        return float(occ["user2_share"])
    return float(occ["amount"])


def _payment_cents_for_resp(payment, responsible: str | None) -> int:
    amount = cents(payment["amount"])
    if responsible not in ("user1", "user2"):
        return amount
    if payment["responsible"] == "shared":
        user1_share = (amount + 1) // 2
        return user1_share if responsible == "user1" else amount - user1_share
    return amount if payment["responsible"] == responsible else 0


def _payment_timestamp(paid_on: date | None) -> str:
    now = datetime.now()
    if paid_on is not None and paid_on > now.date():
        raise HTTPException(status_code=400, detail="Informe uma data de pagamento até hoje.")
    return datetime.combine(paid_on or now.date(), now.time()).isoformat(sep=" ", timespec="seconds")


def _record_debt_payment(conn, item: dict, month: str, paid_at: str) -> None:
    conn.execute(
        """
        INSERT INTO debt_payments (debt_id, month, paid, paid_at, amount, responsible)
        VALUES (?, ?, 1, ?, ?, ?)
        ON CONFLICT(debt_id, month) DO UPDATE SET
            paid = 1, paid_at = excluded.paid_at, amount = excluded.amount, responsible = excluded.responsible
        WHERE debt_payments.paid = 0
        """,
        (item["debt_id"], month, paid_at, item["amount"], item["responsible"]),
    )


def _ensure_unpaid_card_months(conn, debt: dict, since: str | None = None) -> None:
    if not debt["card_id"] or not debt["active"]:
        return
    start = max(debt["start_month"], since) if since else debt["start_month"]
    end = get_debt_end_month(debt) or "9999-12"
    if conn.execute(
        "SELECT 1 FROM card_payments WHERE card_id = ? AND month BETWEEN ? AND ?",
        (debt["card_id"], start, end),
    ).fetchone():
        raise HTTPException(status_code=409, detail="A despesa altera uma fatura paga. Desfaça a baixa da fatura antes de alterar os lançamentos.")


def _has_legacy_card_payments(conn, card_id: int, month: str) -> bool:
    return conn.execute(
        """
        SELECT 1 FROM debt_payments p JOIN debts d ON d.id = p.debt_id
        WHERE d.card_id = ? AND p.month = ? AND p.paid = 1 LIMIT 1
        """,
        (card_id, month),
    ).fetchone() is not None


# ---------------- Cards ----------------
@router.get("/cards")
def list_cards(month: str | None = None):
    target = _due_month(month)
    holidays_cache: dict[int, dict[str, str]] = {}
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT c.*, COALESCE(u.display_name, c.owner) AS owner_name
            FROM cards c
            LEFT JOIN users u ON u.username = c.owner
            WHERE c.active = 1
            ORDER BY owner_name ASC, c.name COLLATE NOCASE ASC
            """
        ).fetchall()
        return [
            {
                **dict(row),
                "active": bool(row["active"]),
                "due_date": get_effective_billing_date(
                    target.year, target.month, row["due_day"], holidays_cache,
                )["effective_date"],
            }
            for row in rows
        ]


@router.post("/cards", status_code=201)
def create_card(payload: CardCreate):
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO cards (name, owner, due_day, color, image_url) VALUES (?, ?, ?, ?, ?)",
            (payload.name.strip(), payload.owner, payload.due_day, payload.color.strip(), payload.image_url.strip()),
        )
        row = conn.execute(
            """
            SELECT c.*, COALESCE(u.display_name, c.owner) AS owner_name
            FROM cards c
            LEFT JOIN users u ON u.username = c.owner
            WHERE c.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
        return {**dict(row), "active": bool(row["active"])}


@router.put("/cards/{card_id}")
def update_card(card_id: int, payload: CardUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM cards WHERE id = ?", (card_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Cartão não encontrado.")
        conn.execute(
            "UPDATE cards SET name = ?, owner = ?, due_day = ?, color = ?, image_url = ? WHERE id = ?",
            (payload.name.strip(), payload.owner, payload.due_day, payload.color.strip(), payload.image_url.strip(), card_id),
        )
        row = conn.execute(
            """
            SELECT c.*, COALESCE(u.display_name, c.owner) AS owner_name
            FROM cards c
            LEFT JOIN users u ON u.username = c.owner
            WHERE c.id = ?
            """,
            (card_id,),
        ).fetchone()
        return {**dict(row), "active": bool(row["active"])}


@router.delete("/cards/{card_id}")
def delete_card(card_id: int):
    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        if conn.execute("SELECT 1 FROM card_payments WHERE card_id = ?", (card_id,)).fetchone():
            raise HTTPException(status_code=409, detail="Cartão com faturas pagas não pode ser removido.")
        conn.execute("DELETE FROM cards WHERE id = ?", (card_id,))
        return {"ok": True}


# ---------------- Debts CRUD ----------------
@router.get("/debts")
def list_debts():
    with db_session() as conn:
        debts = _fetch_all_debts(conn)
        result = []
        for d in debts:
            d["active"] = bool(d["active"])
            d["is_reimbursable"] = bool(d["is_reimbursable"])
            d["reimburse_all_installments"] = bool(d.get("reimburse_all_installments", 1))
            d["reimbursed"] = bool(d["reimbursed"])
            d["end_month"] = get_debt_end_month(d)
            result.append(d)
        return result


@router.post("/debts", status_code=201)
def create_debt(payload: DebtCreate):
    with db_session() as conn:
        _due_month(payload.start_month)
        if payload.debt_type == "INSTALLMENT" and payload.starting_installment > payload.total_installments:
            raise HTTPException(status_code=400, detail="Parcela inicial não pode ser maior que o total de parcelas.")
        conn.execute("BEGIN IMMEDIATE")
        _ensure_unpaid_card_months(conn, payload.model_dump())
        cur = conn.execute(
            """
            INSERT INTO debts (
                description, reason, responsible, debt_type, amount,
                total_installments, starting_installment, start_month, due_day,
                card_id, is_reimbursable, reimburse_client_id, reimburse_payer_name, reimburse_all_installments, active
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.description.strip(),
                payload.reason.strip(),
                payload.responsible,
                payload.debt_type,
                round(float(payload.amount), 2),
                1 if payload.debt_type == "FIXED" else payload.total_installments,
                1 if payload.debt_type == "FIXED" else payload.starting_installment,
                payload.start_month,
                payload.due_day,
                payload.card_id,
                1 if payload.is_reimbursable else 0,
                payload.reimburse_client_id if payload.is_reimbursable else None,
                payload.reimburse_payer_name.strip() if payload.is_reimbursable else "",
                1 if payload.reimburse_all_installments else 0,
                1 if payload.active else 0,
            ),
        )
        if payload.debt_type == "FIXED":
            conn.execute("INSERT INTO debt_fixed_history VALUES (?, ?, ?, ?)",
                         (cur.lastrowid, payload.start_month, round(float(payload.amount), 2), payload.responsible))
        rows = _fetch_all_debts(conn)
        created = next(r for r in rows if r["id"] == cur.lastrowid)
        created["active"] = bool(created["active"])
        created["is_reimbursable"] = bool(created["is_reimbursable"])
        created["reimburse_all_installments"] = bool(created.get("reimburse_all_installments", 1))
        created["reimbursed"] = bool(created["reimbursed"])
        return created


@router.put("/debts/{debt_id}")
def update_debt(debt_id: int, payload: DebtUpdate):
    with db_session() as conn:
        _due_month(payload.start_month)
        if payload.debt_type == "INSTALLMENT" and payload.starting_installment > payload.total_installments:
            raise HTTPException(status_code=400, detail="Parcela inicial não pode ser maior que o total de parcelas.")
        conn.execute("BEGIN IMMEDIATE")
        existing = conn.execute("SELECT * FROM debts WHERE id = ?", (debt_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Dívida não encontrada.")
        has_movements = conn.execute("SELECT 1 FROM debt_payments WHERE debt_id = ? AND paid = 1 UNION SELECT 1 FROM debt_reimbursements WHERE debt_id = ?", (debt_id, debt_id)).fetchone()
        fixed_edit = existing["debt_type"] == payload.debt_type == "FIXED"
        changed = payload.model_dump()
        changed["amount"] = round(float(payload.amount), 2)
        if payload.debt_type == "FIXED":
            changed.update(total_installments=1, starting_installment=1)
        locked_fields = ("card_id", "start_month", "debt_type", "total_installments", "starting_installment")
        has_locked_change = any(existing[field] != changed[field] for field in locked_fields)
        schedule_changed = has_locked_change or existing["active"] != changed["active"]
        amount_changed = cents(existing["amount"]) != cents(changed["amount"]) or existing["responsible"] != payload.responsible
        if has_movements and (has_locked_change or (not fixed_edit and amount_changed)):
            raise HTTPException(status_code=400, detail="Esta despesa tem movimentações registradas. Mantenha o início e o tipo originais.")
        if schedule_changed or amount_changed:
            since = date.today().strftime("%Y-%m") if fixed_edit and not schedule_changed else None
            _ensure_unpaid_card_months(conn, dict(existing), since)
            _ensure_unpaid_card_months(conn, changed, since)
        if fixed_edit and not has_movements and existing["start_month"] != payload.start_month:
            conn.execute("DELETE FROM debt_fixed_history WHERE debt_id = ?", (debt_id,))
        if fixed_edit and (float(existing["amount"]) != payload.amount or existing["responsible"] != payload.responsible or existing["start_month"] != payload.start_month):
            effective_month = max(payload.start_month, date.today().strftime("%Y-%m"))
            conn.execute("INSERT INTO debt_fixed_history VALUES (?, ?, ?, ?) ON CONFLICT(debt_id, effective_month) DO UPDATE SET amount = excluded.amount, responsible = excluded.responsible", (debt_id, effective_month, round(float(payload.amount), 2), payload.responsible))
        conn.execute(
            """
            UPDATE debts
            SET description = ?, reason = ?, responsible = ?, debt_type = ?, amount = ?,
                total_installments = ?, starting_installment = ?, start_month = ?, due_day = ?,
                card_id = ?, is_reimbursable = ?, reimburse_client_id = ?, reimburse_payer_name = ?, reimburse_all_installments = ?, active = ?
            WHERE id = ?
            """,
            (
                payload.description.strip(),
                payload.reason.strip(),
                payload.responsible,
                payload.debt_type,
                round(float(payload.amount), 2),
                1 if payload.debt_type == "FIXED" else payload.total_installments,
                1 if payload.debt_type == "FIXED" else payload.starting_installment,
                payload.start_month,
                payload.due_day,
                payload.card_id,
                1 if payload.is_reimbursable else 0,
                payload.reimburse_client_id if payload.is_reimbursable else None,
                payload.reimburse_payer_name.strip() if payload.is_reimbursable else "",
                1 if payload.reimburse_all_installments else 0,
                1 if payload.active else 0,
                debt_id,
            ),
        )
        rows = _fetch_all_debts(conn)
        updated = next(r for r in rows if r["id"] == debt_id)
        updated["active"] = bool(updated["active"])
        updated["is_reimbursable"] = bool(updated["is_reimbursable"])
        updated["reimburse_all_installments"] = bool(updated.get("reimburse_all_installments", 1))
        updated["reimbursed"] = bool(updated["reimbursed"])
        return updated


@router.delete("/debts/{debt_id}")
def delete_debt(debt_id: int):
    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        existing = conn.execute("SELECT * FROM debts WHERE id = ?", (debt_id,)).fetchone()
        if existing:
            _ensure_unpaid_card_months(conn, dict(existing))
        if conn.execute("SELECT 1 FROM debt_payments WHERE debt_id = ? AND paid = 1 UNION SELECT 1 FROM debt_reimbursements WHERE debt_id = ?", (debt_id, debt_id)).fetchone():
            raise HTTPException(status_code=400, detail="Despesa com movimentações registradas não pode ser excluída.")
        conn.execute("DELETE FROM debts WHERE id = ?", (debt_id,))
        return {"ok": True}


@router.put("/cards/{card_id}/payment")
def register_card_payment(card_id: int, payload: CardPayment):
    _due_month(payload.month)
    paid_at = _payment_timestamp(payload.paid_on)
    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        if not conn.execute("SELECT 1 FROM cards WHERE id = ? AND active = 1", (card_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Cartão não encontrado.")
        if conn.execute(
            "SELECT 1 FROM card_payments WHERE card_id = ? AND month = ?",
            (card_id, payload.month),
        ).fetchone():
            return {"paid": True}
        if _has_legacy_card_payments(conn, card_id, payload.month):
            raise HTTPException(status_code=409, detail="Desfaça as baixas anteriores da fatura antes de registrar o pagamento integral.")

        installments = [
            expand_debt_for_month(debt, payload.month, set())
            for debt in _fetch_all_debts(conn)
            if debt["card_id"] == card_id
        ]
        items = [item for item in installments if item is not None]
        if not items:
            raise HTTPException(status_code=400, detail="A fatura deste mês está vazia.")
        total = sum(cents(item["amount"]) for item in items)
        if total != payload.expected_amount_cents:
            raise HTTPException(status_code=409, detail="O valor da fatura mudou. Confira antes de registrar.")
        user1 = sum(cents(item["user1_share"]) for item in items)
        conn.execute(
            """
            INSERT INTO card_payments (card_id, month, paid_at, total_cents, user1_cents, user2_cents)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (card_id, payload.month, paid_at, total, user1, total - user1),
        )
        return {"paid": True}


@router.delete("/cards/{card_id}/payment")
def undo_card_payment(card_id: int, month: str):
    _due_month(month)
    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM card_payments WHERE card_id = ? AND month = ?", (card_id, month))
        conn.execute(
            """
            UPDATE debt_payments SET paid = 0, paid_at = NULL
            WHERE month = ? AND paid = 1 AND debt_id IN (SELECT id FROM debts WHERE card_id = ?)
            """,
            (month, card_id),
        )
        return {"paid": False}


@router.put("/debts/{debt_id}/payment")
def set_debt_payment(debt_id: int, payload: DebtTogglePay, paid: bool = True):
    _due_month(payload.month)
    paid_at = _payment_timestamp(payload.paid_on) if paid else None
    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        current_debt = next((debt for debt in _fetch_all_debts(conn) if debt["id"] == debt_id), None)
        if not current_debt:
            raise HTTPException(status_code=404, detail="Dívida não encontrada.")
        if current_debt["card_id"]:
            raise HTTPException(status_code=400, detail="Registre o pagamento integral na fatura do cartão.")
        if not paid:
            conn.execute(
                "UPDATE debt_payments SET paid = 0, paid_at = NULL WHERE debt_id = ? AND month = ? AND paid = 1",
                (debt_id, payload.month),
            )
            return {"paid": False}
        paid_set = _fetch_paid_set(conn, payload.month)
        if (debt_id, payload.month) in paid_set:
            return {"paid": True}
        occurrence = expand_debt_for_month(current_debt, payload.month, paid_set)
        if not occurrence:
            raise HTTPException(status_code=400, detail="Parcela não encontrada.")
        if payload.expected_amount_cents is not None and cents(occurrence["amount"]) != payload.expected_amount_cents:
            raise HTTPException(status_code=409, detail="O valor da despesa mudou. Confira antes de registrar.")
        _record_debt_payment(conn, occurrence, payload.month, paid_at)
        return {"paid": True}


@router.put("/debts/{debt_id}/reimbursements/{month}")
def set_reimbursement(debt_id: int, month: str, received: bool = True):
    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        debt = next((d for d in _fetch_all_debts(conn) if d["id"] == debt_id), None)
        try:
            occurrence = expand_debt_for_month(debt, month, set()) if debt else None
        except (ValueError, TypeError):
            occurrence = None
        if not occurrence or not occurrence["is_reimbursable"]:
            raise HTTPException(status_code=400, detail="Parcela reembolsável não encontrada.")
        if received:
            conn.execute("INSERT OR IGNORE INTO debt_reimbursements VALUES (?, ?, ?, ?, ?)",
                         (debt_id, month, occurrence["amount"], occurrence["responsible"], datetime.now().strftime("%Y-%m-%d %H:%M:%S")))
        else:
            conn.execute("DELETE FROM debt_reimbursements WHERE debt_id = ? AND month = ?", (debt_id, month))
        return {"received": received}


# ---------------- Monthly & Annual Views ----------------
@router.get("/debts/month")
def get_debts_month(
    month: Optional[str] = None,
    responsible: Optional[str] = None,
    card_id: Optional[int] = None,
    only_reimbursable: bool = False,
):
    target = _due_month(month)
    target_ym = target.isoformat()[:7]
    holidays_cache: dict[int, dict[str, str]] = {}
    with db_session() as conn:
        debts = _fetch_all_debts(conn)
        payments = {
            row["debt_id"]: row
            for row in conn.execute(
                "SELECT debt_id, paid_at, amount, responsible FROM debt_payments WHERE month = ? AND paid = 1",
                (target_ym,),
            )
        }
        paid_set = {(debt_id, target_ym) for debt_id in payments}
        card_payments = {
            row["card_id"]: row
            for row in conn.execute("SELECT * FROM card_payments WHERE month = ?", (target_ym,))
        }

        occurrences = []
        total_all = 0.0
        total_user1 = 0.0
        total_user2 = 0.0
        total_fixed = 0.0
        total_installment = 0.0
        total_reimbursable = 0.0
        total_reimbursable_pending = 0.0
        paid_cents = 0
        unpaid_cents = 0
        by_card: dict[str, dict] = {}

        for d in debts:
            occ = expand_debt_for_month(d, target_ym, paid_set)
            if not occ:
                continue
            if not _match_filters(occ, responsible, card_id, only_reimbursable):
                continue

            occ["due_date"] = get_effective_billing_date(
                target.year, target.month, occ["due_day"], holidays_cache,
            )["effective_date"]
            occurrences.append(occ)
            val = _occ_amount_for_resp(occ, responsible)
            total_all = round(total_all + val, 2)
            total_user1 = round(total_user1 + occ["user1_share"], 2)
            total_user2 = round(total_user2 + occ["user2_share"], 2)

            if occ["debt_type"] == "FIXED":
                total_fixed = round(total_fixed + val, 2)
            else:
                total_installment = round(total_installment + val, 2)

            if occ["is_reimbursable"]:
                total_reimbursable = round(total_reimbursable + val, 2)
                if not occ["reimbursed"]:
                    total_reimbursable_pending = round(total_reimbursable_pending + val, 2)

            card_payment = card_payments.get(occ["card_id"])
            payment = payments.get(occ["debt_id"])
            if card_payment is not None:
                paid_cents += cents(val)
                occ["paid"] = True
            elif payment is not None:
                paid_cents += _payment_cents_for_resp(payment, responsible)
                occ["paid_at"] = payment["paid_at"]
                occ["paid_amount"] = payment["amount"]
            else:
                unpaid_cents += cents(val)

            if occ["card_id"]:
                ck = str(occ["card_id"])
                if ck not in by_card:
                    by_card[ck] = {
                        "card_id": occ["card_id"],
                        "card_name": occ["card_name"],
                        "card_image_url": occ.get("card_image_url") or "",
                        "card_owner_name": occ["card_owner_name"],
                        "total": 0.0,
                        "reimbursable_total": 0.0,
                        "net_total": 0.0,
                        "user1_total": 0.0,
                        "user2_total": 0.0,
                        "count": 0,
                        "paid": card_payment is not None,
                    }
                by_card[ck]["total"] = round(by_card[ck]["total"] + val, 2)
                if occ["is_reimbursable"]:
                    by_card[ck]["reimbursable_total"] = round(by_card[ck]["reimbursable_total"] + val, 2)
                by_card[ck]["net_total"] = max(0.0, round(by_card[ck]["total"] - by_card[ck]["reimbursable_total"], 2))
                by_card[ck]["user1_total"] = round(by_card[ck]["user1_total"] + occ["user1_share"], 2)
                by_card[ck]["user2_total"] = round(by_card[ck]["user2_total"] + occ["user2_share"], 2)
                by_card[ck]["count"] += 1

        card_payment = card_payments.get(card_id)
        return {
            "month": target_ym,
            "card_payment": (
                {"paid_at": card_payment["paid_at"], "amount": card_payment["total_cents"] / 100}
                if card_payment is not None else None
            ),
            "has_legacy_card_payments": bool(card_id and _has_legacy_card_payments(conn, card_id, target_ym)),
            "summary": {
                "total": total_all,
                "user1_total": total_user1,
                "user2_total": total_user2,
                "fixed_total": total_fixed,
                "installment_total": total_installment,
                "reimbursable_total": total_reimbursable,
                "reimbursable_pending": total_reimbursable_pending,
                "net_own_cost": max(0.0, round(total_all - total_reimbursable, 2)),
                "paid_total": paid_cents / 100,
                "unpaid_total": unpaid_cents / 100,
            },
            "by_card": list(by_card.values()),
            "items": sorted(occurrences, key=lambda occurrence: occurrence["due_date"]),
        }


@router.get("/debts/annual")
def get_debts_annual(
    year: Optional[int] = None,
    responsible: Optional[str] = None,
    card_id: Optional[int] = None,
):
    target_year = year or date.today().year
    with db_session() as conn:
        debts = _fetch_all_debts(conn)
        paid_set = _fetch_paid_set(conn)

        months_data = []
        annual_total = 0.0
        annual_fixed = 0.0
        annual_installment = 0.0
        annual_reimbursable = 0.0
        relief_radar = []

        for m in range(1, 13):
            ym = f"{target_year:04d}-{m:02d}"
            m_fixed = 0.0
            m_inst = 0.0
            m_reimb = 0.0
            m_total = 0.0
            m_user1 = 0.0
            m_user2 = 0.0
            ending_items = []

            for d in debts:
                occ = expand_debt_for_month(d, ym, paid_set)
                if not occ or not _match_filters(occ, responsible, card_id, False):
                    continue
                val = _occ_amount_for_resp(occ, responsible)
                m_total = round(m_total + val, 2)
                m_user1 = round(m_user1 + occ["user1_share"], 2)
                m_user2 = round(m_user2 + occ["user2_share"], 2)
                if occ["debt_type"] == "FIXED":
                    m_fixed = round(m_fixed + val, 2)
                else:
                    m_inst = round(m_inst + val, 2)
                    if occ["is_last_installment"]:
                        ending_items.append({"description": occ["description"], "amount": val})
                if occ["is_reimbursable"]:
                    m_reimb = round(m_reimb + val, 2)

            if ending_items:
                relief_radar.append(
                    {
                        "month": ym,
                        "freed_amount": round(sum(x["amount"] for x in ending_items), 2),
                        "items": ending_items,
                    }
                )

            annual_total = round(annual_total + m_total, 2)
            annual_fixed = round(annual_fixed + m_fixed, 2)
            annual_installment = round(annual_installment + m_inst, 2)
            annual_reimbursable = round(annual_reimbursable + m_reimb, 2)

            months_data.append(
                {
                    "month": ym,
                    "fixed_total": m_fixed,
                    "installment_total": m_inst,
                    "reimbursable_total": m_reimb,
                    "user1_total": m_user1,
                    "user2_total": m_user2,
                    "total": m_total,
                }
            )

        return {
            "year": target_year,
            "annual_summary": {
                "total": annual_total,
                "fixed_total": annual_fixed,
                "installment_total": annual_installment,
                "reimbursable_total": annual_reimbursable,
            },
            "months": months_data,
            "relief_radar": relief_radar,
        }


# ---------------- Reimbursements PDF ----------------
@router.get("/debts/reimbursements/pdf")
def download_reimbursement_pdf(
    client_id: Optional[int] = None,
    payer_name: Optional[str] = None,
    month: Optional[str] = None,
    only_pending: bool = True,
):
    target = _due_month(month) if month is not None else None
    holidays_cache: dict[int, dict[str, str]] = {}
    with db_session() as conn:
        debts = _fetch_all_debts(conn)
        items = []
        payer_label = "Geral"

        if client_id is not None:
            cli = conn.execute("SELECT name FROM clients WHERE id = ?", (client_id,)).fetchone()
            if cli:
                payer_label = cli["name"]
        elif payer_name:
            payer_label = payer_name

        for d in debts:
            if not d.get("is_reimbursable") or not d.get("active"):
                continue
            if only_pending and month and month in d.get("reimbursed_months", []):
                continue
            if client_id is not None and d.get("reimburse_client_id") != client_id:
                continue
            if payer_name and d.get("reimburse_payer_name", "").lower() != payer_name.strip().lower():
                continue

            if target is not None:
                occ = expand_debt_for_month(d, month, set())
                if not occ or not occ.get("is_reimbursable"):
                    continue
                card_label = f"{d['card_name']} ({d['card_owner_name']})" if d.get("card_name") else "À vista / PIX"
                items.append(
                    {
                        "description": d["description"],
                        "reason": d.get("reason") or "",
                        "card_label": card_label,
                        "month_ref": month,
                        "due_date": get_effective_billing_date(
                            target.year, target.month, occ["due_day"], holidays_cache,
                        )["effective_date"],
                        "reimbursed": month in d.get("reimbursed_months", []),
                        "amount": occ["amount"],
                    }
                )
            else:
                card_label = f"{d['card_name']} ({d['card_owner_name']})" if d.get("card_name") else "À vista / PIX"
                rem_inst = (
                    max(1, d["total_installments"] - d["starting_installment"] + 1)
                    if d["debt_type"] == "INSTALLMENT" and d.get("reimburse_all_installments", 1)
                    else 1
                )
                total_item = float(d["amount"]) * rem_inst
                items.append(
                    {
                        "description": d["description"],
                        "reason": d.get("reason") or "",
                        "card_label": card_label,
                        "month_ref": d["start_month"],
                        "due_day": d["due_day"],
                        "reimbursed": bool(d["reimbursed"]),
                        "amount": total_item,
                    }
                )

        settings = conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()
        pdf_bytes = generate_reimbursement_pdf(
            payer_label=payer_label,
            period_label=month or "Todos os lançamentos",
            items=items,
            settings=dict(settings) if settings else {},
        )
        safe = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in payer_label).strip("-") or "Geral"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'inline; filename="Reembolso-{safe}.pdf"'},
        )


# ---------------- Cashflow (Entrada x Saída) ----------------
@router.get("/cashflow")
def get_cashflow(
    year: Optional[int] = None,
    month: Optional[str] = None,
    professional: Optional[str] = None,
):
    today = date.today()
    target_year = year or today.year
    target_month = month or today.strftime("%Y-%m")
    prof_filter = professional if professional in ("user1", "user2") else None

    with db_session() as conn:
        debts = _fetch_all_debts(conn)
        paid_set = _fetch_paid_set(conn)

        prof_sql = " AND e.professional = ?" if prof_filter else ""
        prof_params = (prof_filter,) if prof_filter else ()
        all_open_entries = conn.execute(
            f"""
            SELECT e.total_price, e.execution_date, e.billing_month, COALESCE(cl.closing_day, 15) AS closing_day
            FROM entries e
            LEFT JOIN clients cl ON cl.id = e.client_id
            WHERE e.invoice_id IS NULL{prof_sql}
            """,
            prof_params,
        ).fetchall()
        all_invoices = conn.execute(
            "SELECT id, total, reference_month, due_date, status, paid_at FROM invoices WHERE status != 'CANCELADA'"
        ).fetchall()

        def entry_receive_ym(row) -> str:
            if row["billing_month"]:
                return str(row["billing_month"])[:7]
            exec_date = str(row["execution_date"] or "")
            if len(exec_date) < 10:
                return exec_date[:7]
            exec_ym = exec_date[:7]
            try:
                exec_day = int(exec_date[8:10])
                closing_day = int(row["closing_day"] or 15)
            except (TypeError, ValueError):
                return exec_ym
            return add_months_ym(exec_ym, 1) if exec_day >= closing_day else exec_ym

        def calc_month(ym: str) -> dict:
            # Entradas que efetivamente são recebidas dentro do mês ym (considerando ciclo de fechamento e vencimento)
            planned = sum(cents(row["total_price"]) for row in all_open_entries if entry_receive_ym(row) == ym)
            received = 0
            for inv in all_invoices:
                shares = invoice_shares(conn, inv["id"], inv["total"])
                amount = shares.get(prof_filter, 0) if prof_filter else cents(inv["total"])
                inv_ym = (inv["due_date"] or "")[:7] or (inv["reference_month"] or "")[:7]
                if inv_ym == ym:
                    planned += amount
                if inv["status"] == "PAGA" and (inv["paid_at"] or "")[:7] == ym:
                    received += amount
            srv_total = planned / 100
            srv_received = received / 100

            # Saídas & Reembolsos do mês
            out_total = 0.0
            out_paid = 0.0
            reimb_total = 0.0
            reimb_received = 0.0

            for d in debts:
                occ = expand_debt_for_month(d, ym, paid_set)
                if not occ:
                    continue
                if prof_filter and occ["responsible"] not in (prof_filter, "shared"):
                    continue
                val = _occ_amount_for_resp(occ, prof_filter)
                out_total = round(out_total + val, 2)
                if occ["is_reimbursable"]:
                    reimb_total = round(reimb_total + val, 2)

            for table, date_column in (("debt_payments", "paid_at"), ("debt_reimbursements", "received_at")):
                condition = " AND paid = 1" if table == "debt_payments" else ""
                rows = conn.execute(f"SELECT amount, responsible FROM {table} WHERE substr({date_column}, 1, 7) = ?{condition}", (ym,)).fetchall()
                total_cents = sum(_payment_cents_for_resp(row, prof_filter) for row in rows)
                if table == "debt_payments":
                    out_paid = total_cents / 100
                else:
                    reimb_received = total_cents / 100

            card_paid_column = {"user1": "user1_cents", "user2": "user2_cents"}.get(prof_filter, "total_cents")
            card_paid_cents = conn.execute(
                f"SELECT COALESCE(SUM({card_paid_column}), 0) FROM card_payments WHERE substr(paid_at, 1, 7) = ?",
                (ym,),
            ).fetchone()[0]
            out_paid = (cents(out_paid) + card_paid_cents) / 100
            out_gross = out_total
            out_total = max(0.0, round(out_gross - reimb_total, 2))
            in_total = round(srv_total, 2)
            in_received = round(srv_received, 2)
            balance_projected = round(in_total - out_total, 2)
            balance_realized = round(in_received - out_paid, 2)

            return {
                "month": ym,
                "services_in": srv_total,
                "services_received": srv_received,
                "reimburse_in": reimb_total,
                "reimburse_received": reimb_received,
                "in_total": in_total,
                "in_received": in_received,
                "out_gross": out_gross,
                "out_total": out_total,
                "out_paid": out_paid,
                "balance_projected": balance_projected,
                "balance_realized": balance_realized,
            }

        selected_month_data = calc_month(target_month)
        annual_months = [calc_month(f"{target_year:04d}-{m:02d}") for m in range(1, 13)]

        return {
            "year": target_year,
            "month": target_month,
            "professional": prof_filter or "all",
            "current": selected_month_data,
            "months": annual_months,
            "annual_totals": {
                "in_total": round(sum(x["in_total"] for x in annual_months), 2),
                "out_total": round(sum(x["out_total"] for x in annual_months), 2),
                "balance_projected": round(sum(x["balance_projected"] for x in annual_months), 2),
            },
        }
