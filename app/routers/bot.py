import hmac
import os
import time
from datetime import date, datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.database import db_session, get_db_path
from app.debts_logic import expand_debt_for_month
from app.money import cents
from app.routers.debts import (
    _due_month,
    _ensure_unpaid_card_months,
    _fetch_all_debts,
    _fetch_paid_set,
    _payment_timestamp,
    _record_debt_payment,
)


def require_bot_token(request: Request) -> None:
    expected = os.environ.get("BOT_API_TOKEN", "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="BOT_API_TOKEN não configurado no servidor.",
        )
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token ausente ou inválido.",
        )
    provided = auth[7:].strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido.",
        )


router = APIRouter(prefix="/api/bot", tags=["bot"], dependencies=[Depends(require_bot_token)])

RESP_LABELS = {
    "user1": "Pessoa 1",
    "user2": "Pessoa 2",
    "shared": "Dividido",
}


def _resp_label(code: Optional[str]) -> str:
    return RESP_LABELS.get(code or "", code or "Pessoa 1")


def _db_last_modified_epoch() -> float:
    db_path = get_db_path()
    candidates = [db_path, Path(f"{db_path}-wal")]
    mtimes = [p.stat().st_mtime for p in candidates if p.exists()]
    return max(mtimes) if mtimes else time.time()


class BotPayRequest(BaseModel):
    kind: str = Field(..., pattern="^(card|debt)$")
    id: int = Field(..., ge=1)
    month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    paid: bool = True


class BotDebtCreate(BaseModel):
    description: str = Field(..., min_length=1, max_length=180)
    card_id: Optional[int] = None
    responsible: str = Field(..., pattern="^(user1|user2|shared)$")
    debt_type: str = Field("INSTALLMENT", pattern="^(FIXED|INSTALLMENT)$")
    amount: float = Field(..., gt=0)
    total_installments: int = Field(1, ge=1, le=120)
    starting_installment: int = Field(1, ge=1, le=120)
    start_month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    due_day: Optional[int] = Field(None, ge=1, le=31)
    reason: str = ""


def _build_month_view(conn, target_ym: str) -> dict:
    _due_month(target_ym)
    cards_by_id = {
        row["id"]: dict(row)
        for row in conn.execute("SELECT * FROM cards").fetchall()
    }
    debts = _fetch_all_debts(conn)
    payments = {
        row["debt_id"]: row
        for row in conn.execute(
            "SELECT debt_id, paid_at, amount, responsible FROM debt_payments WHERE month = ? AND paid = 1",
            (target_ym,),
        ).fetchall()
    }
    paid_set = {(debt_id, target_ym) for debt_id in payments}
    card_payments = {
        row["card_id"]: row
        for row in conn.execute("SELECT * FROM card_payments WHERE month = ?", (target_ym,)).fetchall()
    }

    card_groups: dict[int, dict] = {}
    standalone_items: list[dict] = []

    total_cents = 0
    paid_cents = 0
    user1_cents = 0
    user2_cents = 0

    for d in debts:
        occ = expand_debt_for_month(d, target_ym, paid_set)
        if not occ:
            continue

        amt_c = cents(occ["amount"])
        fil_c = cents(occ["user1_share"])
        lar_c = cents(occ["user2_share"])

        total_cents += amt_c
        user1_cents += fil_c
        user2_cents += lar_c

        cid = occ.get("card_id")
        if cid is not None and cid in cards_by_id:
            card = cards_by_id[cid]
            grp = card_groups.get(cid)
            if grp is None:
                owner_code = card.get("owner") or "user1"
                owner_lbl = _resp_label(owner_code)
                cname = card["name"].strip()
                # Se o nome do cartão ainda não contém o nome do titular, adiciona entre parênteses
                if owner_lbl.lower() not in cname.lower():
                    display_name = f"Cartão {cname} ({owner_lbl})"
                else:
                    display_name = cname if cname.lower().startswith("cart") else f"Cartão {cname}"
                grp = {
                    "key": f"card:{cid}",
                    "kind": "card",
                    "id": cid,
                    "card_id": cid,
                    "debt_id": None,
                    "name": display_name,
                    "short_name": cname,
                    "owner": owner_code,
                    "responsible": owner_code,
                    "responsible_label": owner_lbl,
                    "due_day": int(card["due_day"]),
                    "total_cents": 0,
                    "user1_cents": 0,
                    "user2_cents": 0,
                    "items_count": 0,
                    "all_legacy_paid": True,
                }
                card_groups[cid] = grp
            grp["total_cents"] += amt_c
            grp["user1_cents"] += fil_c
            grp["user2_cents"] += lar_c
            grp["items_count"] += 1
            if occ["debt_id"] not in payments:
                grp["all_legacy_paid"] = False
        else:
            is_paid = occ["debt_id"] in payments
            if is_paid:
                paid_cents += amt_c
            is_inst = occ["debt_type"] == "INSTALLMENT"
            standalone_items.append(
                {
                    "key": f"debt:{occ['debt_id']}",
                    "kind": "debt",
                    "id": occ["debt_id"],
                    "card_id": None,
                    "debt_id": occ["debt_id"],
                    "name": occ["description"],
                    "short_name": occ["description"],
                    "owner": None,
                    "responsible": occ["responsible"],
                    "responsible_label": _resp_label(occ["responsible"]),
                    "due_day": int(occ["due_day"]),
                    "amount": round(amt_c / 100, 2),
                    "user1_share": round(fil_c / 100, 2),
                    "user2_share": round(lar_c / 100, 2),
                    "installment": occ["current_installment"] if is_inst else None,
                    "total": occ["total_installments"] if is_inst else None,
                    "paid": is_paid,
                    "debt_type": occ["debt_type"],
                }
            )

    card_items: list[dict] = []
    for cid, grp in card_groups.items():
        if grp["total_cents"] <= 0:
            continue
        is_card_paid = (cid in card_payments) or (grp["items_count"] > 0 and grp["all_legacy_paid"])
        if is_card_paid:
            paid_cents += grp["total_cents"]
        card_items.append(
            {
                "key": grp["key"],
                "kind": "card",
                "id": cid,
                "card_id": cid,
                "debt_id": None,
                "name": grp["name"],
                "short_name": grp["short_name"],
                "owner": grp["owner"],
                "responsible": grp["responsible"],
                "responsible_label": grp["responsible_label"],
                "due_day": grp["due_day"],
                "amount": round(grp["total_cents"] / 100, 2),
                "user1_share": round(grp["user1_cents"] / 100, 2),
                "user2_share": round(grp["user2_cents"] / 100, 2),
                "installment": None,
                "total": None,
                "paid": is_card_paid,
                "items_count": grp["items_count"],
                "debt_type": "CARD",
            }
        )

    all_items = sorted(
        card_items + standalone_items,
        key=lambda x: (x["due_day"], 0 if x["kind"] == "card" else 1, x["name"].lower()),
    )

    last_mod = _db_last_modified_epoch()
    now_ts = time.time()

    return {
        "month": target_ym,
        "last_modified_epoch": round(last_mod, 3),
        "age_seconds": max(0, int(now_ts - last_mod)),
        "summary": {
            "total": round(total_cents / 100, 2),
            "paid_total": round(paid_cents / 100, 2),
            "unpaid_total": round(max(0, total_cents - paid_cents) / 100, 2),
            "user1_total": round(user1_cents / 100, 2),
            "user2_total": round(user2_cents / 100, 2),
        },
        "items": all_items,
    }


@router.get("/cards")
def bot_list_cards():
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id, name, owner, due_day, active
            FROM cards
            WHERE active = 1
            ORDER BY owner ASC, name COLLATE NOCASE ASC
            """
        ).fetchall()
        result = []
        for r in rows:
            owner_lbl = _resp_label(r["owner"])
            cname = r["name"].strip()
            display = f"Cartão {cname} ({owner_lbl})" if owner_lbl.lower() not in cname.lower() else cname
            result.append(
                {
                    "id": r["id"],
                    "name": cname,
                    "owner": r["owner"],
                    "owner_label": owner_lbl,
                    "due_day": int(r["due_day"]),
                    "display_name": display,
                }
            )
        return result


@router.get("/month")
def bot_get_month(month: Optional[str] = None):
    target = _due_month(month)
    target_ym = target.isoformat()[:7]
    with db_session() as conn:
        return _build_month_view(conn, target_ym)


@router.post("/pay")
def bot_set_payment(payload: BotPayRequest):
    _due_month(payload.month)
    paid_at = _payment_timestamp(None) if payload.paid else None
    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        if payload.kind == "card":
            card = conn.execute("SELECT * FROM cards WHERE id = ?", (payload.id,)).fetchone()
            if not card:
                raise HTTPException(status_code=404, detail="Cartão não encontrado.")
            if not payload.paid:
                conn.execute("DELETE FROM card_payments WHERE card_id = ? AND month = ?", (payload.id, payload.month))
                conn.execute(
                    """
                    UPDATE debt_payments SET paid = 0, paid_at = NULL
                    WHERE month = ? AND paid = 1 AND debt_id IN (SELECT id FROM debts WHERE card_id = ?)
                    """,
                    (payload.month, payload.id),
                )
            else:
                already = conn.execute(
                    "SELECT 1 FROM card_payments WHERE card_id = ? AND month = ?",
                    (payload.id, payload.month),
                ).fetchone()
                if not already:
                    items = [
                        occ
                        for d in _fetch_all_debts(conn)
                        if d["card_id"] == payload.id
                        and (occ := expand_debt_for_month(d, payload.month, set())) is not None
                    ]
                    if not items:
                        raise HTTPException(status_code=400, detail="A fatura deste cartão está vazia neste mês.")
                    # Limpa eventuais baixas individuais legadas desse cartão no mês para evitar duplicidade no caixa
                    conn.execute(
                        """
                        UPDATE debt_payments SET paid = 0, paid_at = NULL
                        WHERE month = ? AND paid = 1 AND debt_id IN (SELECT id FROM debts WHERE card_id = ?)
                        """,
                        (payload.month, payload.id),
                    )
                    total = sum(cents(item["amount"]) for item in items)
                    user1 = sum(cents(item["user1_share"]) for item in items)
                    conn.execute(
                        """
                        INSERT INTO card_payments (card_id, month, paid_at, total_cents, user1_cents, user2_cents)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (payload.id, payload.month, paid_at, total, user1, total - user1),
                    )
        else:
            current_debt = next((d for d in _fetch_all_debts(conn) if d["id"] == payload.id), None)
            if not current_debt:
                raise HTTPException(status_code=404, detail="Conta não encontrada.")
            if current_debt["card_id"]:
                raise HTTPException(status_code=400, detail="Esta compra pertence a um cartão; dê baixa no cartão.")
            if not payload.paid:
                conn.execute(
                    "UPDATE debt_payments SET paid = 0, paid_at = NULL WHERE debt_id = ? AND month = ? AND paid = 1",
                    (payload.id, payload.month),
                )
            else:
                paid_set = _fetch_paid_set(conn, payload.month)
                if (payload.id, payload.month) not in paid_set:
                    occ = expand_debt_for_month(current_debt, payload.month, paid_set)
                    if not occ:
                        raise HTTPException(status_code=400, detail="Conta não ativa neste mês.")
                    _record_debt_payment(conn, occ, payload.month, paid_at)

        return _build_month_view(conn, payload.month)


@router.post("/debts", status_code=201)
def bot_create_debt(payload: BotDebtCreate):
    _due_month(payload.start_month)
    if payload.debt_type == "INSTALLMENT" and payload.starting_installment > payload.total_installments:
        raise HTTPException(status_code=400, detail="Parcela inicial maior que o total de parcelas.")

    with db_session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        due_day = payload.due_day
        if payload.card_id is not None:
            card = conn.execute("SELECT * FROM cards WHERE id = ? AND active = 1", (payload.card_id,)).fetchone()
            if not card:
                raise HTTPException(status_code=404, detail="Cartão não encontrado ou inativo.")
            due_day = int(card["due_day"])
        elif due_day is None:
            raise HTTPException(status_code=400, detail="Informe o dia de vencimento para contas sem cartão.")

        debt_dict = {
            "card_id": payload.card_id,
            "active": True,
            "start_month": payload.start_month,
            "debt_type": payload.debt_type,
            "total_installments": 1 if payload.debt_type == "FIXED" else payload.total_installments,
            "starting_installment": 1 if payload.debt_type == "FIXED" else payload.starting_installment,
        }
        _ensure_unpaid_card_months(conn, debt_dict)

        amt = round(float(payload.amount), 2)
        cur = conn.execute(
            """
            INSERT INTO debts (
                description, reason, responsible, debt_type, amount,
                total_installments, starting_installment, start_month, due_day,
                card_id, is_reimbursable, reimburse_client_id, reimburse_payer_name, reimburse_all_installments, active
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, '', 1, 1)
            """,
            (
                payload.description.strip(),
                payload.reason.strip(),
                payload.responsible,
                payload.debt_type,
                amt,
                debt_dict["total_installments"],
                debt_dict["starting_installment"],
                payload.start_month,
                due_day,
                payload.card_id,
            ),
        )
        if payload.debt_type == "FIXED":
            conn.execute(
                "INSERT INTO debt_fixed_history VALUES (?, ?, ?, ?)",
                (cur.lastrowid, payload.start_month, amt, payload.responsible),
            )
        rows = _fetch_all_debts(conn)
        created = next(r for r in rows if r["id"] == cur.lastrowid)
        current_ym = date.today().strftime("%Y-%m")
        view_ym = payload.start_month if payload.start_month == current_ym else current_ym
        return {
            "created": {
                "id": created["id"],
                "description": created["description"],
                "amount": created["amount"],
                "total_installments": created["total_installments"],
                "starting_installment": created["starting_installment"],
                "start_month": created["start_month"],
                "due_day": created["due_day"],
                "responsible": created["responsible"],
                "responsible_label": _resp_label(created["responsible"]),
                "card_id": created["card_id"],
                "card_name": created.get("card_name") or "",
            },
            "month_data": _build_month_view(conn, view_ym),
        }
