import calendar
import json
from datetime import date, timedelta
import httpx

from app.database import db_session

BRASIL_API_URL = "https://brasilapi.com.br/api/feriados/v1/{year}"


def _fetch_national_holidays_from_api(year: int) -> dict[str, str]:
    try:
        with httpx.Client(timeout=2.5) as client:
            resp = client.get(BRASIL_API_URL.format(year=year))
            if resp.status_code == 200:
                data = resp.json()
                return {item["date"]: item["name"] for item in data if "date" in item and "name" in item}
    except Exception:
        pass
    return {}


def get_holidays_for_year(year: int) -> dict[str, str]:
    holidays: dict[str, str] = {}

    with db_session() as conn:
        row = conn.execute("SELECT payload FROM holiday_cache WHERE year = ?", (year,)).fetchone()
        if row:
            try:
                holidays.update(json.loads(row["payload"]))
            except Exception:
                pass
        else:
            fetched = _fetch_national_holidays_from_api(year)
            if fetched:
                conn.execute(
                    "INSERT OR REPLACE INTO holiday_cache (year, payload) VALUES (?, ?)",
                    (year, json.dumps(fetched, ensure_ascii=False)),
                )
                holidays.update(fetched)

        custom_rows = conn.execute(
            "SELECT date, description FROM custom_holidays WHERE substr(date, 1, 4) = ?",
            (str(year),),
        ).fetchall()
        for r in custom_rows:
            holidays[r["date"]] = r["description"]

    return holidays


def is_business_day(target: date, holidays_cache: dict[int, dict[str, str]] | None = None) -> tuple[bool, str | None]:
    if target.weekday() == 5:
        return False, "Sábado"
    if target.weekday() == 6:
        return False, "Domingo"

    cache = holidays_cache if holidays_cache is not None else {}
    if target.year not in cache:
        cache[target.year] = get_holidays_for_year(target.year)

    iso = target.isoformat()
    if iso in cache[target.year]:
        return False, f"Feriado ({cache[target.year][iso]})"
    return True, None


def clamp_day_to_month(year: int, month: int, closing_day: int) -> date:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(closing_day, last_day))


def get_due_date_info(base_date: date, holidays_cache: dict[int, dict[str, str]] | None = None) -> dict:
    if holidays_cache is None:
        holidays_cache = {}
    current = base_date
    shift_reasons: list[str] = []

    while True:
        ok, reason = is_business_day(current, holidays_cache)
        if ok:
            break
        if reason and reason not in shift_reasons:
            shift_reasons.append(reason)
        current += timedelta(days=1)

    return {
        "base_date": base_date.isoformat(),
        "effective_date": current.isoformat(),
        "shifted": current != base_date,
        "shift_reason": ", ".join(shift_reasons) if shift_reasons else None,
    }


def get_effective_billing_date(
    year: int, month: int, closing_day: int, holidays_cache: dict[int, dict[str, str]] | None = None,
) -> dict:
    return get_due_date_info(clamp_day_to_month(year, month, closing_day), holidays_cache)


def get_effective_invoice_due_date(due_date: str, holidays_cache: dict[int, dict[str, str]] | None = None) -> str:
    try:
        target = date.fromisoformat(due_date)
    except ValueError:
        return due_date
    return get_due_date_info(target, holidays_cache)["effective_date"]


def add_months(year: int, month: int, delta: int) -> tuple[int, int]:
    total = (year * 12 + (month - 1)) + delta
    new_year = total // 12
    new_month = (total % 12) + 1
    return new_year, new_month


def get_cycle_range(year: int, month: int, closing_day: int) -> tuple[date, date]:
    """
    Returns (cycle_start, cycle_end) for the billing month (year, month).
    Example: if closing_day=15 and billing is 2026-11, cycle covers 2026-10-15 through 2026-11-14.
    """
    prev_year, prev_month = add_months(year, month, -1)
    cycle_start = clamp_day_to_month(prev_year, prev_month, closing_day)
    current_closing = clamp_day_to_month(year, month, closing_day)
    cycle_end = current_closing - timedelta(days=1)
    if cycle_end < cycle_start:
        cycle_end = cycle_start
    return cycle_start, cycle_end


def get_next_billing_info(closing_day: int, today: date | None = None) -> dict:
    ref = today or date.today()
    holidays_cache: dict[int, dict[str, str]] = {}
    target_year, target_month = add_months(ref.year, ref.month, -1)
    info = get_effective_billing_date(target_year, target_month, closing_day, holidays_cache)
    while date.fromisoformat(info["effective_date"]) < ref:
        target_year, target_month = add_months(target_year, target_month, 1)
        info = get_effective_billing_date(target_year, target_month, closing_day, holidays_cache)

    effective_date = date.fromisoformat(info["effective_date"])
    cycle_start, cycle_end = get_cycle_range(target_year, target_month, closing_day)
    days_until = (effective_date - ref).days

    return {
        "reference_month": f"{target_year:04d}-{target_month:02d}",
        "base_date": info["base_date"],
        "effective_date": info["effective_date"],
        "shifted": info["shifted"],
        "shift_reason": info["shift_reason"],
        "days_until": days_until,
        "due_today": days_until == 0,
        "cycle_start": cycle_start.isoformat(),
        "cycle_end": cycle_end.isoformat(),
    }


def get_previous_closed_cycle(closing_day: int, today: date | None = None) -> dict:
    """
    Returns the most recent billing cycle whose effective_date <= today (already closed/due).
    """
    ref = today or date.today()
    holidays_cache: dict[int, dict[str, str]] = {}
    target_year, target_month = ref.year, ref.month
    info = get_effective_billing_date(target_year, target_month, closing_day, holidays_cache)
    while date.fromisoformat(info["effective_date"]) > ref:
        target_year, target_month = add_months(target_year, target_month, -1)
        info = get_effective_billing_date(target_year, target_month, closing_day, holidays_cache)

    cycle_start, cycle_end = get_cycle_range(target_year, target_month, closing_day)
    return {
        "reference_month": f"{target_year:04d}-{target_month:02d}",
        "base_date": info["base_date"],
        "effective_date": info["effective_date"],
        "cycle_start": cycle_start.isoformat(),
        "cycle_end": cycle_end.isoformat(),
    }
