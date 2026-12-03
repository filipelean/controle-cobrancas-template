from typing import Optional
from app.money import cents


def months_between(start_ym: str, target_ym: str) -> int:
    sy, sm = map(int, start_ym.split("-"))
    ty, tm = map(int, target_ym.split("-"))
    return (ty - sy) * 12 + (tm - sm)


def add_months_ym(ym: str, delta: int) -> str:
    y, m = map(int, ym.split("-"))
    total = (y * 12 + (m - 1)) + delta
    return f"{total // 12:04d}-{(total % 12) + 1:02d}"


def get_debt_end_month(debt: dict) -> Optional[str]:
    if debt["debt_type"] == "FIXED":
        return None
    remaining = max(0, int(debt["total_installments"]) - int(debt["starting_installment"]))
    return add_months_ym(debt["start_month"], remaining)


def expand_debt_for_month(debt: dict, target_ym: str, paid_set: set[tuple[int, str]]) -> Optional[dict]:
    if not debt.get("active", 1):
        return None

    diff = months_between(debt["start_month"], target_ym)
    if diff < 0:
        return None

    debt_type = debt["debt_type"]
    version = next((v for v in reversed(debt.get("fixed_history", [])) if v["effective_month"] <= target_ym), None) if debt_type == "FIXED" else None
    amount = round(float(version["amount"] if version else debt["amount"]), 2)
    is_last = False

    if debt_type == "FIXED":
        installment_label = "Fixa"
        current_inst = None
    else:
        total_inst = int(debt["total_installments"])
        start_inst = int(debt["starting_installment"])
        current_inst = start_inst + diff
        if current_inst > total_inst:
            return None
        installment_label = f"{current_inst}/{total_inst}"
        is_last = current_inst == total_inst

    resp = version["responsible"] if version else debt["responsible"]
    if resp == "shared":
        user1_cents = (cents(amount) + 1) // 2
        user1_share = user1_cents / 100
        user2_share = (cents(amount) - user1_cents) / 100
    elif resp == "user2":
        user1_share = 0.0
        user2_share = amount
    else:
        user1_share = amount
        user2_share = 0.0

    paid = (debt["id"], target_ym) in paid_set
    is_reimb = bool(debt.get("is_reimbursable"))
    if is_reimb and debt_type == "INSTALLMENT" and not debt.get("reimburse_all_installments", 1):
        is_reimb = current_inst == start_inst

    return {
        "debt_id": debt["id"],
        "month": target_ym,
        "description": debt["description"],
        "reason": debt.get("reason") or "",
        "responsible": resp,
        "debt_type": debt_type,
        "amount": amount,
        "user1_share": user1_share,
        "user2_share": user2_share,
        "installment_label": installment_label,
        "current_installment": current_inst,
        "total_installments": int(debt["total_installments"]),
        "is_last_installment": is_last,
        "due_day": int(debt["due_day"]),
        "card_id": debt.get("card_id"),
        "card_name": debt.get("card_name") or "",
        "card_image_url": debt.get("card_image_url") or "",
        "card_owner": debt.get("card_owner") or "",
        "card_owner_name": debt.get("card_owner_name") or "",
        "is_reimbursable": is_reimb,
        "reimburse_client_id": debt.get("reimburse_client_id"),
        "reimburse_client_name": debt.get("reimburse_client_name") or "",
        "reimburse_payer_name": debt.get("reimburse_payer_name") or "",
        "reimbursed": target_ym in debt.get("reimbursed_months", set()),
        "paid": paid,
    }
