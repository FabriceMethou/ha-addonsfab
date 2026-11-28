"""
Exchange rates from the European Central Bank, kept current once a day.

The rates used to be typed by hand in Settings and never changed: a year on,
NOK was 6% off, and every report converted last year's transactions at that
one rate. Now the ECB's daily reference rates, through the Frankfurter
service (api.frankfurter.dev: free, no key), fill exchange_rate_history from
the first transaction on, and each transaction is converted at the rate of its
own date (database.RateBook).

The request carries currency codes and dates only. The ECB publishes about 30
currencies on working days; a currency it does not publish keeps the rate typed
in Settings. If the service cannot be reached, the last rates stay in use and
the next hourly check tries again. The setting `auto_refresh_rates` turns it off.
"""
import logging
import time
from datetime import date, timedelta
from typing import Callable, Dict, List, Optional

import requests

import price_refresh

logger = logging.getLogger(__name__)

SOURCE_URL = "https://api.frankfurter.dev/v1"
ENABLED_PREFERENCE = 'auto_refresh_rates'
LAST_RUN_PREFERENCE = 'last_rate_refresh'
#: Where the history starts before the first transaction: a Monday transaction
#: after a holiday still finds the working day before it.
MARGIN_DAYS = 10
#: One request per year of history at most, to keep each answer small.
CHUNK_DAYS = 366
TIMEOUT_SECONDS = 20
HEADERS = {"User-Agent": "MyFinance (Home Assistant add-on)"}


def _get(path: str, params: Optional[dict] = None) -> dict:
    response = requests.get(f"{SOURCE_URL}{path}", params=params, headers=HEADERS,
                            timeout=TIMEOUT_SECONDS)
    response.raise_for_status()
    return response.json()


def published_currencies(get: Optional[Callable] = None) -> set:
    """The codes the ECB publishes, EUR included."""
    return set((get or _get)("/currencies")) | {"EUR"}


def fetch_rates(start: date, end: date, codes: List[str],
                get: Optional[Callable] = None) -> Dict[str, Dict[str, float]]:
    """{date: {code: EUR for one unit}} for the working days from start to end.

    The service quotes units per euro (1 EUR = 11.2 SEK); the app stores the
    other way round (1 SEK = 0.0892 EUR).
    """
    get = get or _get
    rates: Dict[str, Dict[str, float]] = {}
    chunk_start = start
    while chunk_start <= end:
        chunk_end = min(chunk_start + timedelta(days=CHUNK_DAYS - 1), end)
        answer = get(f"/{chunk_start.isoformat()}..{chunk_end.isoformat()}",
                     {"base": "EUR", "symbols": ",".join(sorted(codes))})
        for day, quotes in (answer.get("rates") or {}).items():
            for code, per_euro in quotes.items():
                if per_euro:
                    rates.setdefault(day, {})[code] = 1.0 / per_euro
        chunk_start = chunk_end + timedelta(days=1)
    return rates


def _history_start(conn, today: date) -> date:
    first = conn.execute("""
        SELECT MIN(d) FROM (SELECT MIN(transaction_date) AS d FROM transactions
                            UNION ALL SELECT MIN(opening_date) FROM accounts)
    """).fetchone()[0]
    start = date.fromisoformat(str(first)[:10]) if first else today
    return min(start, today) - timedelta(days=MARGIN_DAYS)


def refresh(db, today: Optional[date] = None, get: Optional[Callable] = None) -> dict:
    """Bring the ECB rates up to date. Returns what changed, for the API.

    The first run fills the history from before the first transaction; later
    runs fetch from the last ECB day on. For the dates fetched, the ECB rows
    replace any other (the copies of the hand-typed rate). The currency's
    current rate becomes the latest ECB rate.
    """
    today = today or date.today()
    get = get or _get
    with db.db_connection(commit=False) as conn:
        active = [r[0] for r in conn.execute(
            "SELECT code FROM currencies WHERE is_active = 1 AND code != 'EUR'")]
    published = published_currencies(get)
    covered = sorted(c for c in active if c in published)
    manual = sorted(c for c in active if c not in published)
    if not covered:
        return {"updated": [], "manual": manual, "as_of": None, "days": 0}

    with db.db_connection(commit=False) as conn:
        last = conn.execute(f"""
            SELECT code, MAX(effective_date) FROM exchange_rate_history
             WHERE source = 'ecb' AND code IN ({','.join('?' * len(covered))})
             GROUP BY code
        """, covered).fetchall()
        history_start = _history_start(conn, today)
    last_by_code = {code: date.fromisoformat(str(day)[:10]) for code, day in last}
    # From the oldest gap: a currency added later is filled from the start.
    start = min(last_by_code.get(code, history_start) for code in covered)
    rates = fetch_rates(start, today, covered, get)
    if not rates:
        return {"updated": [], "manual": manual, "as_of": None, "days": 0}

    first_day, last_day = min(rates), max(rates)
    with db.db_connection(commit=True) as conn:
        conn.execute(f"""
            DELETE FROM exchange_rate_history
             WHERE source != 'ecb' AND effective_date >= ?
               AND code IN ({','.join('?' * len(covered))})
        """, [first_day, *covered])
        conn.executemany("""
            INSERT INTO exchange_rate_history (code, rate_to_eur, effective_date, source)
            VALUES (?, ?, ?, 'ecb')
            ON CONFLICT(code, effective_date)
            DO UPDATE SET rate_to_eur = excluded.rate_to_eur, source = 'ecb'
        """, [(code, rate, day) for day, quotes in rates.items() for code, rate in quotes.items()])
        latest = {}
        for day in sorted(rates):
            latest.update(rates[day])
        for code, rate in latest.items():
            conn.execute("""
                UPDATE currencies SET exchange_rate_to_eur = ?, updated_at = CURRENT_TIMESTAMP
                 WHERE code = ?
            """, (rate, code))
    db.set_preference('last_rate_date', last_day)
    logger.info("Exchange rates from the ECB up to %s for %s (%d days)",
                last_day, ", ".join(sorted(latest)), len(rates))
    return {"updated": sorted(latest), "manual": manual, "as_of": last_day, "days": len(rates)}


def run_forever(db) -> None:
    """Thread body: like the price refresh, a check every hour, once a day."""
    time.sleep(price_refresh.FIRST_CHECK_AFTER_SECONDS)
    while True:
        try:
            price_refresh.refresh_if_due(db, lambda: refresh(db), enabled=ENABLED_PREFERENCE,
                                         last_run=LAST_RUN_PREFERENCE, what="exchange rate")
        except Exception as e:
            logger.warning("Exchange rate check failed: %s", e)
        time.sleep(price_refresh.CHECK_EVERY_SECONDS)
