import os
import json
import tempfile
from datetime import date
from pathlib import Path

os.environ["DB_PATH"] = str(Path(tempfile.gettempdir()) / "app_test.db")

from app.business_days import (  # noqa: E402
    get_cycle_range,
    get_due_date_info,
    get_effective_billing_date,
    get_next_billing_info,
    get_previous_closed_cycle,
)
from app.database import db_session, init_db  # noqa: E402


def setup_module():
    db_file = Path(os.environ["DB_PATH"])
    if db_file.exists():
        db_file.unlink()
    init_db()
    # Seed national holiday cache for 2026 so tests are deterministic and offline-safe
    with db_session() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO holiday_cache (year, payload) VALUES (?, ?)",
            (
                2026,
                json.dumps({
                    "2026-11-02": "Finados",
                    "2026-11-15": "Proclamação da República",
                    "2026-11-20": "Dia da Consciência Negra",
                }),
            ),
        )


def test_business_day_exact_when_weekday():
    # 2026-10-15 is Thursday (not a holiday)
    info = get_effective_billing_date(2026, 10, 15)
    assert info["base_date"] == "2026-10-15"
    assert info["effective_date"] == "2026-10-15"
    assert info["shifted"] is False


def test_sunday_and_holiday_shift_to_monday():
    # 2026-11-15 is Sunday + holiday -> shifts to Monday 2026-11-16
    info = get_effective_billing_date(2026, 11, 15)
    assert info["base_date"] == "2026-11-15"
    assert info["effective_date"] == "2026-11-16"
    assert info["shifted"] is True


def test_friday_holiday_shifts_across_weekend():
    # 2026-11-20 is Friday holiday -> Saturday 21 -> Sunday 22 -> Monday 2026-11-23
    info = get_effective_billing_date(2026, 11, 20)
    assert info["base_date"] == "2026-11-20"
    assert info["effective_date"] == "2026-11-23"
    assert info["shifted"] is True


def test_cycle_range_and_next_billing():
    start, end = get_cycle_range(2026, 11, 15)
    assert start == date(2026, 10, 15)
    assert end == date(2026, 11, 14)

    nxt = get_next_billing_info(15, today=date(2026, 11, 16))
    assert nxt["effective_date"] == "2026-11-16"
    assert nxt["due_today"] is True


def test_due_date_rolls_to_next_month_after_weekend():
    info = get_due_date_info(date(2026, 10, 31))
    assert info["effective_date"] == "2026-11-03"
    assert info["base_date"] == "2026-10-31"


def test_previous_cycle_remains_next_until_shifted_due_date():
    next_billing = get_next_billing_info(31, today=date(2026, 11, 1))
    assert next_billing["reference_month"] == "2026-10"
    assert next_billing["effective_date"] == "2026-11-03"
    assert get_previous_closed_cycle(31, today=date(2026, 11, 1))["reference_month"] == "2026-09"
    assert get_previous_closed_cycle(31, today=date(2026, 11, 3))["reference_month"] == "2026-10"
