"""
Reconciliation API endpoints
CSV-based transaction reconciliation and matching
"""
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, status
from pydantic import BaseModel
from typing import List, Optional, Dict, Any
import sys
import os
import tempfile
import csv
import re
import json
from io import StringIO
from datetime import datetime, timedelta
from itertools import combinations

sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
import month_close
import statement_readers
from utils import short_number
from api.auth import get_current_user, User

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py

# French month mapping for date parsing
FRENCH_MONTHS = {
    'janv.': 1, 'janvier': 1,
    'févr.': 2, 'février': 2, 'fevr.': 2, 'fevrier': 2,
    'mars': 3,
    'avr.': 4, 'avril': 4,
    'mai': 5,
    'juin': 6,
    'juil.': 7, 'juillet': 7,
    'août': 8, 'aout': 8,
    'sept.': 9, 'septembre': 9,
    'oct.': 10, 'octobre': 10,
    'nov.': 11, 'novembre': 11,
    'déc.': 12, 'décembre': 12, 'dec.': 12, 'decembre': 12
}


# Pydantic models
class ReconciliationComplete(BaseModel):
    account_id: int
    validation_date: str
    actual_balance: float
    matched_count: int = 0
    added_count: int = 0
    flagged_count: int = 0
    # Checked from the statement's summary of all accounts, not its lines.
    from_summary: bool = False


def parse_french_date(date_str: str) -> str:
    """
    Parse date to ISO format. Supports:
        ISO format:    '2026-02-01'       -> '2026-02-01'
        French format: '01 sept. 2025'    -> '2025-09-01'
        French format: '15 janvier 2025'  -> '2025-01-15'
    """
    date_str = date_str.strip()

    # ISO format: YYYY-MM-DD (also handles datetime like 2026-02-01T01:42:32Z)
    iso_match = re.match(r'^(\d{4}-\d{2}-\d{2})', date_str)
    if iso_match:
        return iso_match.group(1)

    parts = date_str.split()
    if len(parts) != 3:
        raise ValueError(f"Invalid date format: {date_str}")

    day = int(parts[0])
    month_str = parts[1].lower()
    year = int(parts[2])

    month = FRENCH_MONTHS.get(month_str)
    if not month:
        raise ValueError(f"Unknown French month: {month_str}")

    return f"{year:04d}-{month:02d}-{day:02d}"


def parse_european_amount(amount_str: str) -> float:
    """
    Parse European format amount to float.
    Examples:
        '26,85 €' -> 26.85
        '1 000,50 €' -> 1000.50
        '-500,00 €' -> -500.00
        '1.000,50 €' -> 1000.50 (with dot as thousands separator)
    """
    if not amount_str:
        return 0.0

    # Remove currency symbol and whitespace
    cleaned = amount_str.replace('€', '').replace('\xa0', '').strip()

    # Only a leading sign makes the amount negative. Testing for '-' anywhere
    # turned any string containing a dash — a date, a reference — negative.
    # Parenthesised negatives are the other common accounting convention.
    if cleaned.startswith('(') and cleaned.endswith(')'):
        cleaned = cleaned[1:-1]
        is_negative = True
    else:
        is_negative = cleaned.startswith('-')
    cleaned = cleaned.lstrip('+-')

    # Remove thousands separators (space or dot)
    cleaned = cleaned.replace(' ', '')

    # Handle case where dot is thousands separator (e.g., "1.000,50")
    if '.' in cleaned and ',' in cleaned:
        # Dot is thousands separator, comma is decimal
        cleaned = cleaned.replace('.', '')
    elif re.fullmatch(r'\d{1,3}(\.\d{3})+', cleaned):
        # "1.000" with no comma is a thousand, not one
        cleaned = cleaned.replace('.', '')

    # Replace comma decimal separator with dot
    cleaned = cleaned.replace(',', '.')

    try:
        value = float(cleaned)
        return -value if is_negative else value
    except ValueError:
        raise ValueError(f"Could not parse amount: {amount_str}")


def parse_us_amount(amount_str: str) -> float:
    """
    Parse US/UK format amount (comma thousands, dot decimal) to float.
    Used for Revolut exports.
    Examples:
        '7.93'      -> 7.93
        '-26.04'    -> -26.04
        '3,552.42'  -> 3552.42
        '10000.00'  -> 10000.0
    """
    if not amount_str:
        return 0.0

    cleaned = amount_str.replace('€', '').replace('\xa0', '').replace(' ', '').strip()

    is_negative = cleaned.startswith('-')
    cleaned = cleaned.replace('-', '')

    # Remove thousands separators (comma); dot stays as decimal separator
    cleaned = cleaned.replace(',', '')

    try:
        value = float(cleaned)
        return -value if is_negative else value
    except ValueError:
        raise ValueError(f"Could not parse amount: {amount_str}")


def extract_recipient_from_description(description: str, transaction_type: str) -> Optional[str]:
    """
    Extract likely recipient from CSV description based on transaction type.
    """
    if not description:
        return None

    # Clean up the description
    cleaned = description.strip()

    # For transfers (Virement), often the name is in the description
    if transaction_type.lower() in ['virement', 'avoir']:
        # Take first meaningful words (often the name)
        words = cleaned.split()
        if len(words) >= 2:
            return ' '.join(words[:3])

    # For bank charges/debits, extract company name
    if 'prelevement' in transaction_type.lower():
        return cleaned[:50] if len(cleaned) > 50 else cleaned

    # Default: return first 50 chars of description
    return cleaned[:50] if len(cleaned) > 50 else cleaned


def _decode_csv(raw: bytes) -> str:
    """Decode a bank export, trying the encodings they actually ship.

    utf-8-sig strips the BOM Excel adds; latin-1 accepts anything as a last
    resort so a stray byte cannot make a whole statement unreadable.
    """
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise HTTPException(status_code=400, detail="Could not decode the CSV file")


def _suggest_column_map(headers: List[str]) -> Dict[str, str]:
    """Best guess at which column is which, to pre-fill the mapping form.

    Purely a convenience: the user confirms it. Matching is on substrings in
    several languages because these files come from Danish, Swedish, German and
    English banks.
    """
    hints = {
        'date': ('date', 'dato', 'datum', 'bokf', 'valuta', 'when', 'jour'),
        'amount': ('amount', 'beløb', 'belopp', 'betrag', 'montant', 'sum', 'value'),
        'description': ('description', 'tekst', 'text', 'label', 'libell',
                        'verwendungszweck', 'narrative', 'details'),
        'payee': ('payee', 'counterparty', 'modtager', 'mottagare',
                  'beneficiary', 'destinataire', 'name'),
        'currency': ('currency', 'valuta', 'devise', 'währung'),
        'balance': ('balance', 'saldo', 'solde', 'kontostand'),
        'type': ('type', 'transaktionstyp', 'kind', 'category'),
    }
    suggestion = {}
    taken = set()
    for field, needles in hints.items():
        for header in headers:
            if header in taken:
                continue
            low = header.strip().lower()
            if any(n in low for n in needles):
                suggestion[field] = header
                taken.add(header)
                break
    return suggestion


# Fields a profile can map. Only date and amount are required — everything else
# improves matching but is not needed to reconcile.
MAPPABLE_FIELDS = {
    'date': 'Transaction date',
    'amount': 'Amount (signed, or use "amounts are unsigned")',
    'description': 'Description / label',
    'payee': 'Payee or counterparty',
    'currency': 'Currency code',
    'balance': 'Running balance',
    'type': 'Transaction type',
}


def parse_date_flexible(value: str, date_format: Optional[str] = None) -> str:
    """Parse a date into ISO form, trying the layouts banks actually use.

    A profile can pin an explicit strptime pattern; without one this walks the
    common orderings. Ambiguous DD/MM vs MM/DD is resolved in favour of
    day-first, which is what European exports use — pin date_format when a bank
    is American.
    """
    value = (value or '').strip()
    if not value:
        raise ValueError("Empty date")

    if date_format:
        return datetime.strptime(value[:len(value)], date_format).date().isoformat()

    # ISO first, including timestamps like 2026-02-01T01:42:32Z
    iso = re.match(r'^(\d{4}-\d{2}-\d{2})', value)
    if iso:
        return iso.group(1)

    for pattern in ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y",
                    "%Y/%m/%d", "%m/%d/%Y",
                    "%d/%m/%y", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(value[:19].split(" ")[0] if pattern.count("%") < 4 else value,
                                     pattern).date().isoformat()
        except ValueError:
            continue

    # French month names, e.g. "01 sept. 2025"
    try:
        return parse_french_date(value)
    except ValueError:
        pass

    raise ValueError(f"Unrecognised date format: {value}")


def parse_amount_with_format(value: str, amount_format: str = 'european') -> float:
    """Parse an amount using the profile's declared convention."""
    if amount_format == 'us':
        return parse_us_amount(value)
    return parse_european_amount(value)


def parse_csv_with_profile(file_content: str, profile: Dict[str, Any]) -> tuple:
    """Parse any bank CSV using a saved column mapping.

    This is the generic path: instead of recognising a layout, it is told which
    column means what. Output matches parse_csv_rows() exactly so the rest of
    reconciliation is unchanged.
    """
    column_map = profile['column_map']
    amount_format = profile.get('amount_format', 'european')
    date_format = profile.get('date_format')
    invert = profile.get('invert_amount', False)
    row_filter = profile.get('row_filter') or {}

    transactions, parse_errors = [], []
    reader = csv.DictReader(StringIO(file_content))

    def column(row, field):
        source = column_map.get(field)
        return (row.get(source) or '').strip() if source else ''

    for row_idx, row in enumerate(reader):
        try:
            # Row filters drop the rows a bank includes but a ledger should not —
            # pending Revolut entries, a savings pot in a mixed export.
            skip = False
            for col, accepted in row_filter.items():
                actual = (row.get(col) or '').strip()
                if accepted and actual not in accepted:
                    skip = True
                    break
            if skip:
                continue

            raw_date = column(row, 'date')
            if not raw_date:
                continue

            parsed_date = parse_date_flexible(raw_date, date_format)
            amount = parse_amount_with_format(column(row, 'amount'), amount_format)
            if invert:
                amount = -amount

            description = column(row, 'description')
            payee = column(row, 'payee')
            tx_type = column(row, 'type')

            balance = None
            if column_map.get('balance'):
                try:
                    balance = parse_amount_with_format(column(row, 'balance'), amount_format)
                except ValueError:
                    balance = None

            transactions.append({
                'date': parsed_date,
                'original_date': raw_date,
                'type': tx_type,
                'amount': amount,
                'balance': balance,
                'description': description,
                'suggested_recipient': payee or extract_recipient_from_description(
                    description, tx_type),
            })

        except ValueError as e:
            parse_errors.append(f"Row {row_idx + 2}: {e}")
            continue

    return transactions, parse_errors


def parse_csv_rows(file_content: str, account_currency: Optional[str] = None) -> tuple:
    """
    Parse bank CSV content into normalized transactions, auto-detecting the layout
    from the header row.

    Supported layouts:
      - Trade Republic: lowercase `datetime`/`date`, `amount`, `balance`, `type`,
        `description` columns with European amounts (`26,85 €`).
      - Revolut: `Type, Product, Started Date, Completed Date, Description, Amount,
        Fee, Currency, State, Balance` with US amounts (`3552.42`).

    Revolut-specific handling:
      - Only `COMPLETED` rows are kept (PENDING/REVERTED/DECLINED rows haven't
        settled and aren't reflected in the Balance column).
      - The `Completed Date` (settlement) is used as the transaction date, falling
        back to `Started Date` when it's empty. Completed Date is what users record
        for Revolut transactions — month-boundary direct debits often start a few
        days before they settle, and the ledger entry lands on the settlement date.
      - The `Fee` column is ignored for matching: the per-transaction `Amount` is
        what the user typically records, and the `Balance` column already reflects
        fees for the ending-balance check.
      - Revolut exports a single file covering every product. When the export mixes
        the main `Current` account with a savings pot (which appears as
        `Product=Deposit`, e.g. "Instant Access Savings"), each inter-pot transfer
        shows up on both sides. To avoid phantom rows, only `Current` rows are kept
        when any exist; otherwise all rows are used (e.g. a savings-only export).
      - Rows whose `Currency` doesn't match the account currency are skipped.

    Returns (transactions, parse_errors). Transactions are NOT date-filtered.
    """
    transactions = []
    parse_errors = []

    reader = csv.DictReader(StringIO(file_content))
    fieldnames = reader.fieldnames or []
    is_revolut = (
        'Started Date' in fieldnames
        and 'Completed Date' in fieldnames
        and 'Amount' in fieldnames
    )

    rows = list(reader)

    # For Revolut multi-product exports, prefer the main "Current" account rows.
    revolut_use_current_only = False
    if is_revolut:
        products = {(r.get('Product') or '').strip() for r in rows}
        revolut_use_current_only = 'Current' in products

    for row_idx, row in enumerate(rows):
        try:
            if is_revolut:
                state = (row.get('State') or '').strip().upper()
                if state and state != 'COMPLETED':
                    continue

                product = (row.get('Product') or '').strip()
                if revolut_use_current_only and product != 'Current':
                    continue

                row_currency = (row.get('Currency') or '').strip()
                if account_currency and row_currency and row_currency.upper() != account_currency.upper():
                    continue

                date_field = (row.get('Completed Date') or row.get('Started Date') or '').strip()
                amount_field = (row.get('Amount') or '').strip()
                balance_field = (row.get('Balance') or '').strip()
                tx_type = (row.get('Type') or '').strip()
                description = (row.get('Description') or '').strip()
                amount_parser = parse_us_amount
            else:
                # Trade Republic / generic: prefer 'datetime' (execution timestamp)
                # over 'date' (settlement/booking date) when both are present.
                datetime_field = (row.get('datetime') or '').strip()
                date_field = datetime_field if datetime_field else (row.get('date') or '').strip()
                amount_field = (row.get('amount') or '').strip()
                balance_field = (row.get('balance') or '').strip()
                tx_type = (row.get('type') or '').strip()
                description = (row.get('description') or '').strip()
                amount_parser = parse_european_amount

            if not date_field:
                parse_errors.append(f"Row {row_idx + 2}: Missing date")
                continue

            parsed_date = parse_french_date(date_field)

            if not amount_field:
                parse_errors.append(f"Row {row_idx + 2}: Missing amount")
                continue

            amount = amount_parser(amount_field)

            balance = None
            if balance_field:
                try:
                    balance = amount_parser(balance_field)
                except ValueError:
                    pass  # Balance parsing is optional

            transactions.append({
                'date': parsed_date,
                'original_date': date_field,
                'type': tx_type,
                'amount': amount,
                'balance': balance,
                'description': description,
                'suggested_recipient': extract_recipient_from_description(description, tx_type),
            })

        except ValueError as e:
            parse_errors.append(f"Row {row_idx + 2}: {str(e)}")
            continue

    return transactions, parse_errors


AMOUNT_TOLERANCE = 0.01
# A card payment is booked by the bank one to five days after the day it was
# made, which is the day entered in the app (Trade Republic, 2026).
DATE_TOLERANCE_DAYS = 5


def _iso(value: Optional[str]) -> Optional[datetime]:
    try:
        return datetime.strptime((value or '')[:10], '%Y-%m-%d')
    except ValueError:
        return None


def _days_apart(a: Optional[str], b: Optional[str]) -> Optional[int]:
    da, db_ = _iso(a), _iso(b)
    if da is None or db_ is None:
        return None
    return abs((da - db_).days)


def _within(a: Optional[str], b: Optional[str]) -> bool:
    days = _days_apart(a, b)
    return days is not None and days <= DATE_TOLERANCE_DAYS


def _system_date(sys_tx: Dict) -> Optional[str]:
    return sys_tx.get('transaction_date') or sys_tx.get('date')


def _name_key(text: Optional[str]) -> str:
    """The first word of a payee or shop, to tell whether two lines are from the
    same place ("LUFTHANSA 2202253096793" and "Lufthansa")."""
    words = re.findall(r'[a-zà-ÿ]{3,}', (text or '').lower())
    return words[0] if words else ''


def _bank_name_key(csv_tx: Dict) -> str:
    return _name_key(csv_tx.get('suggested_recipient') or csv_tx.get('description'))


def _ipo_subscription(csv_transactions: List[Dict], refund_idx: int, taken) -> Optional[int]:
    """The subscription a new listing's refund belongs to: the closest one
    before it, within 31 days."""
    refund = csv_transactions[refund_idx]
    found, found_days = None, 32
    for idx, line in enumerate(csv_transactions):
        if idx in taken or line.get('kind') != 'ipo' or line['date'] > refund['date']:
            continue
        days = _days_apart(line['date'], refund['date'])
        if days is not None and days < found_days:
            found, found_days = idx, days
    return found


# Purchases of fractional units are worth units × price, rounded per fund: the
# rows of one payment can add up to a few cents more or less than it (210.04
# for 210.00). Up to this much, and 1 % of the payment, is that rounding.
PURCHASE_ROUNDING_EUROS = 1.00
PURCHASE_ROUNDING_SHARE = 0.01


def _rounding_only(total: float, payment: float) -> bool:
    gap = abs(total - payment)
    return gap <= PURCHASE_ROUNDING_EUROS and gap <= abs(payment) * PURCHASE_ROUNDING_SHARE


def _purchase_groups(system_transactions: List[Dict], taken: set) -> Dict[tuple, List[Dict]]:
    """App rows of purchases (or sales) made the same day in the same
    investment account, two or more: together, one payment at the bank."""
    groups: Dict[tuple, List[Dict]] = {}
    for sys_tx in system_transactions:
        if sys_tx['id'] in taken or not sys_tx.get('investment_account_id'):
            continue
        key = (sys_tx['investment_account_id'], sys_tx.get('trade_type'), _system_date(sys_tx))
        groups.setdefault(key, []).append(sys_tx)
    return {k: rows for k, rows in groups.items() if len(rows) >= 2}


def match_transactions(csv_transactions: List[Dict], system_transactions: List[Dict]) -> Dict:
    """
    Pair the bank's lines with the app's rows.

    - A bank line and an app row match when their signed amounts are equal
      (money in never pairs with money out) and they are at most
      DATE_TOLERANCE_DAYS apart. Pairs are made closest date first, over the
      whole statement, so one line never takes another's partner.
    - Then one bank line against all the rows of a group (`group_key`), such
      as the interest and capital of one loan payment.
    - Then a bank line with a fee (Revolut) against two app rows: the amount
      without the fee, and the fee entered as its own line.
    - Then the current account's transfers to and from a savings pot
      (`kind` 'savings_pot'), together, against the one app row of the
      interest they come to.
    - Then one bank line against the purchases made the same day in one
      investment account (`investment_account_id`, set for trade rows), whose
      total differs from it by rounding only: one payment into a life
      insurance spread over several funds.
    - Then one app row against two or three bank lines of the same shop that
      add up to it (two tickets of one flight entered as one expense).

    When dates differ, the match says so (date_mismatch, days_difference).
    """
    matched = []
    matched_system_ids = set()
    matched_csv_indices = set()

    # Single rows: every possible pair, closest dates first.
    pairs = []
    for csv_idx, csv_tx in enumerate(csv_transactions):
        for order, sys_tx in enumerate(system_transactions):
            if abs(sys_tx['amount'] - csv_tx['amount']) >= AMOUNT_TOLERANCE:
                continue
            days = _days_apart(csv_tx['date'], _system_date(sys_tx))
            if days is not None and days <= DATE_TOLERANCE_DAYS:
                # A savings pot's transfer gives way to another line of the
                # same amount: its own match is the pot's interest, below.
                pot = csv_tx.get('kind') == 'savings_pot'
                pairs.append((days, pot, csv_idx, order))
    for days, _pot, csv_idx, order in sorted(pairs):
        sys_tx = system_transactions[order]
        if csv_idx in matched_csv_indices or sys_tx['id'] in matched_system_ids:
            continue
        matched.append({
            'csv_index': csv_idx,
            'system_id': sys_tx['id'],
            'date_mismatch': days > 0,
            'csv_date': csv_transactions[csv_idx]['date'],
            'system_date': _system_date(sys_tx),
            'days_difference': days,
        })
        matched_system_ids.add(sys_tx['id'])
        matched_csv_indices.add(csv_idx)

    # A whole group of rows that are one movement at the bank.
    groups = {}
    for sys_tx in system_transactions:
        if sys_tx.get('group_key'):
            groups.setdefault(sys_tx['group_key'], []).append(sys_tx)

    for csv_idx, csv_tx in enumerate(csv_transactions):
        if csv_idx in matched_csv_indices:
            continue
        best_group, best_days = None, DATE_TOLERANCE_DAYS + 1
        for rows in groups.values():
            if len(rows) < 2 or any(r['id'] in matched_system_ids for r in rows):
                continue
            if abs(sum(r['amount'] for r in rows) - csv_tx['amount']) >= AMOUNT_TOLERANCE:
                continue
            spans = [_days_apart(csv_tx['date'], _system_date(r)) for r in rows]
            if None in spans:
                continue
            if max(spans) < best_days:
                best_group, best_days = rows, max(spans)
        if best_group:
            for sys_tx in best_group:
                matched.append({
                    'csv_index': csv_idx,
                    'system_id': sys_tx['id'],
                    'date_mismatch': best_days > 0,
                    'csv_date': csv_tx['date'],
                    'system_date': _system_date(sys_tx),
                    'days_difference': best_days,
                })
                matched_system_ids.add(sys_tx['id'])
            matched_csv_indices.add(csv_idx)

    # One payment for several purchases: the monthly payment into a life
    # insurance (one "PRLV SURAVENIR −210" at the bank) is spread over several
    # funds, each entered as its own purchase paid from this account.
    for csv_idx, csv_tx in enumerate(csv_transactions):
        if csv_idx in matched_csv_indices:
            continue
        best_rows, best_days = None, DATE_TOLERANCE_DAYS + 1
        for rows in _purchase_groups(system_transactions, matched_system_ids).values():
            total = sum(r['amount'] for r in rows)
            if (total > 0) != (csv_tx['amount'] > 0) or not _rounding_only(total, csv_tx['amount']):
                continue
            days = _days_apart(csv_tx['date'], _system_date(rows[0]))
            if days is not None and days < best_days:
                best_rows, best_days = rows, days
        if not best_rows:
            continue
        for sys_tx in best_rows:
            matched.append({
                'csv_index': csv_idx,
                'system_id': sys_tx['id'],
                'date_mismatch': best_days > 0,
                'csv_date': csv_tx['date'],
                'system_date': _system_date(sys_tx),
                'days_difference': best_days,
                'purchases': len(best_rows),
                'purchases_account': sys_tx.get('investment_account_name'),
                'purchases_total': round(sum(r['amount'] for r in best_rows), 2),
            })
            matched_system_ids.add(sys_tx['id'])
        matched_csv_indices.add(csv_idx)

    # A fee entered as its own line: Revolut's −3000 with a 4.48 fee is, in the
    # app, −3000 to the person and −4.48 to the bank.
    for csv_idx, csv_tx in enumerate(csv_transactions):
        if csv_idx in matched_csv_indices or not csv_tx.get('fee'):
            continue
        free = [r for r in system_transactions if r['id'] not in matched_system_ids
                and _within(csv_tx['date'], _system_date(r))]
        main = next((r for r in free
                     if abs(r['amount'] - csv_tx['amount_before_fee']) < AMOUNT_TOLERANCE), None)
        fee = next((r for r in free if r is not main
                    and abs(r['amount'] + csv_tx['fee']) < AMOUNT_TOLERANCE), None)
        if not main or not fee:
            continue
        for sys_tx in (main, fee):
            days = _days_apart(csv_tx['date'], _system_date(sys_tx))
            matched.append({
                'csv_index': csv_idx,
                'system_id': sys_tx['id'],
                'date_mismatch': days > 0,
                'csv_date': csv_tx['date'],
                'system_date': _system_date(sys_tx),
                'days_difference': days,
                'fee_apart': csv_tx['fee'],
            })
            matched_system_ids.add(sys_tx['id'])
        matched_csv_indices.add(csv_idx)

    # Money that went to a savings pot and came back: on the current account,
    # the pot's transfers in and out (`kind` 'savings_pot') add up to the
    # interest it earned, the one line the app needs for them.
    pot = [i for i, c in enumerate(csv_transactions)
           if c.get('kind') == 'savings_pot' and i not in matched_csv_indices]
    if len(pot) >= 2:
        total = round(sum(csv_transactions[i]['amount'] for i in pot), 2)
        first = min(csv_transactions[i]['date'] for i in pot)
        last = max(csv_transactions[i]['date'] for i in pot)
        interest = None
        if abs(total) >= AMOUNT_TOLERANCE:
            interest = next((
                r for r in system_transactions
                if r['id'] not in matched_system_ids
                and abs(r['amount'] - total) < AMOUNT_TOLERANCE
                and (_system_date(r) or '') >= first
                and (_within(_system_date(r), last) or (_system_date(r) or '') <= last)), None)
        if interest is not None:
            for csv_idx in pot:
                days = _days_apart(csv_transactions[csv_idx]['date'], _system_date(interest))
                matched.append({
                    'csv_index': csv_idx,
                    'system_id': interest['id'],
                    'date_mismatch': days > 0,
                    'csv_date': csv_transactions[csv_idx]['date'],
                    'system_date': _system_date(interest),
                    'days_difference': days,
                    'combined': True,
                    'savings_pot': total,
                })
                matched_csv_indices.add(csv_idx)
            matched_system_ids.add(interest['id'])

    # Shares of a new listing (IPO): the subscription and the later refund of
    # what was not allotted are, together, one purchase in the app (the trade's
    # cash row, tax included), dated around the refund.
    for refund_idx, refund in enumerate(csv_transactions):
        if refund_idx in matched_csv_indices or refund.get('kind') != 'ipo_refund':
            continue
        subscription_idx = _ipo_subscription(csv_transactions, refund_idx, matched_csv_indices)
        if subscription_idx is None:
            continue
        net = csv_transactions[subscription_idx]['amount'] + refund['amount']
        best, best_days = None, DATE_TOLERANCE_DAYS + 1
        for sys_tx in system_transactions:
            if sys_tx['id'] in matched_system_ids or abs(sys_tx['amount'] - net) >= AMOUNT_TOLERANCE:
                continue
            days = _days_apart(refund['date'], _system_date(sys_tx))
            if days is not None and days < best_days:
                best, best_days = sys_tx, days
        if best is None:
            continue
        for csv_idx in (subscription_idx, refund_idx):
            days = _days_apart(csv_transactions[csv_idx]['date'], _system_date(best))
            matched.append({
                'csv_index': csv_idx,
                'system_id': best['id'],
                'date_mismatch': days > 0,
                'csv_date': csv_transactions[csv_idx]['date'],
                'system_date': _system_date(best),
                'days_difference': days,
                'combined': True,
            })
            matched_csv_indices.add(csv_idx)
        matched_system_ids.add(best['id'])

    # One app row for several bank lines of the same shop.
    for sys_tx in system_transactions:
        if sys_tx['id'] in matched_system_ids or sys_tx.get('is_incoming_transfer'):
            continue
        key = _name_key(sys_tx.get('destinataire'))
        if not key:
            continue
        candidates = [
            i for i, c in enumerate(csv_transactions)
            if i not in matched_csv_indices and _bank_name_key(c) == key
            and (c['amount'] > 0) == (sys_tx['amount'] > 0)
            and _within(c['date'], _system_date(sys_tx))
        ]
        found = None
        for size in (2, 3):
            for combo in combinations(candidates, size):
                if abs(sum(csv_transactions[i]['amount'] for i in combo) - sys_tx['amount']) < AMOUNT_TOLERANCE:
                    found = combo
                    break
            if found:
                break
        if not found:
            continue
        for csv_idx in found:
            days = _days_apart(csv_transactions[csv_idx]['date'], _system_date(sys_tx))
            matched.append({
                'csv_index': csv_idx,
                'system_id': sys_tx['id'],
                'date_mismatch': days > 0,
                'csv_date': csv_transactions[csv_idx]['date'],
                'system_date': _system_date(sys_tx),
                'days_difference': days,
                'combined': True,
            })
            matched_csv_indices.add(csv_idx)
        matched_system_ids.add(sys_tx['id'])

    missing_from_system = [i for i in range(len(csv_transactions)) if i not in matched_csv_indices]
    not_in_csv = [tx['id'] for tx in system_transactions if tx['id'] not in matched_system_ids]

    return {
        'matched': matched,
        'missing_from_system': missing_from_system,
        'not_in_csv': not_in_csv,
        'exact_matches': sum(1 for m in matched if not m['date_mismatch']),
        'date_mismatch_matches': sum(1 for m in matched if m['date_mismatch']),
    }


# ── Tax or fees missing from a trade: OUR rule, not the bank's ──────────────
# Trade Republic's account statement gives one amount per trade, never its
# split into shares, fees and tax. When the bank took a little more than the
# trade's cash row in the app, the difference is tax or fees the trade was
# entered without. Which of the two is a guess, decided here and shown on the
# page as "our rule". Change it here only.
TRADE_COST_RULE = {
    # The most the bank may take above the trade for it to be the same one.
    'max_euros': 5.0,
    'max_share': 0.02,
    # Savings plans have no order fee at Trade Republic: a difference is tax.
    'savings_plan': 'tax',
    # Any other order pays a fixed 1 € fee: exactly that is fees.
    'order_fee': 1.00,
    'order_fee_is': 'fees',
}


def _trade_cost_guess(lines: List[Dict], missing: float) -> Dict[str, Optional[str]]:
    """What TRADE_COST_RULE says the difference is, and why."""
    if any((l.get('description') or '').lower().startswith('savings plan') for l in lines):
        return {'suggest': TRADE_COST_RULE['savings_plan'], 'reason': 'savings_plan'}
    if abs(missing - TRADE_COST_RULE['order_fee']) < AMOUNT_TOLERANCE:
        return {'suggest': TRADE_COST_RULE['order_fee_is'], 'reason': 'order_fee'}
    return {'suggest': None, 'reason': None}


def _trade_cost_candidates(csv_transactions: List[Dict], missing: List[int], taken: set):
    """Bank purchases left over, as (line indices, amount, date): single buys,
    and an IPO's subscription with its refund (dated at the refund)."""
    for idx in missing:
        line = csv_transactions[idx]
        if idx in taken:
            continue
        if line.get('kind') == 'buy':
            yield [idx], line['amount'], line['date']
        elif line.get('kind') == 'ipo_refund':
            subscription = _ipo_subscription(csv_transactions, idx, taken)
            if subscription is not None and subscription in missing:
                net = round(csv_transactions[subscription]['amount'] + line['amount'], 2)
                yield [subscription, idx], net, line['date']


def _trade_costs(csv_transactions, by_id, missing, extra, bank_hints, app_hints):
    """A trade in the app short of what the bank took: TRADE_COST_RULE."""
    for sys_id in extra:
        row = by_id[sys_id]
        if not row.get('trade_id') or row['amount'] >= 0 or sys_id in app_hints:
            continue
        limit = max(TRADE_COST_RULE['max_euros'], TRADE_COST_RULE['max_share'] * abs(row['amount']))
        best = None
        for indices, amount, day in _trade_cost_candidates(csv_transactions, missing, set(bank_hints)):
            short = round(row['amount'] - amount, 2)      # what the bank took more
            days = _days_apart(day, _system_date(row))
            if not (AMOUNT_TOLERANCE <= short <= limit) or days is None or days > DATE_TOLERANCE_DAYS:
                continue
            if best is None or (days, short) < (best[3], best[2]):
                best = (indices, amount, short, days)
        if best is None:
            continue
        indices, amount, short, _ = best
        guess = _trade_cost_guess([csv_transactions[i] for i in indices], short)
        app_hints[sys_id] = {'kind': 'trade_cost', 'trade_id': row['trade_id'],
                             'csv_indices': indices, 'bank_amount': amount,
                             'missing': short, **guess}
        for idx in indices:
            bank_hints[idx] = {'kind': 'trade_cost', 'system_id': sys_id, 'missing': short}


def explain_unmatched(csv_transactions: List[Dict], system_transactions: List[Dict],
                      result: Dict) -> Dict[str, Dict]:
    """Why a line is left over, when it can be told.

    Bank lines: two lines that cancel each other out (money sent to someone
    and sent back by them within two days) need nothing in the app. Money to
    and from a savings pot that found no interest line says what it comes to.
    App rows: a row with the same amount, payee and dates as another row the
    bank did show was probably entered twice; a row of the same shop as a bank
    line left over, a few days apart, probably has its amount mistyped.
    """
    by_id = {s['id']: s for s in system_transactions}
    missing = result['missing_from_system']
    extra = [i for i in result['not_in_csv'] if i in by_id]
    matched_ids = {m['system_id'] for m in result['matched']}
    bank_hints: Dict[int, Dict] = {}
    app_hints: Dict[int, Dict] = {}

    for a, b in combinations(missing, 2):
        ca, cb = csv_transactions[a], csv_transactions[b]
        if a in bank_hints or b in bank_hints:
            continue
        days = _days_apart(ca['date'], cb['date'])
        # Only money sent and sent back between the same two people: rent paid
        # with a transfer of the same amount just received cancels nothing.
        same_party = _bank_name_key(ca) and _bank_name_key(ca) == _bank_name_key(cb)
        if (days is not None and days <= 2 and same_party
                and abs(ca['amount'] + cb['amount']) < AMOUNT_TOLERANCE):
            bank_hints[a] = {'kind': 'cancels_out', 'with_index': b}
            bank_hints[b] = {'kind': 'cancels_out', 'with_index': a}

    pot = [i for i in missing if csv_transactions[i].get('kind') == 'savings_pot'
           and i not in bank_hints]
    if pot:
        total = round(sum(csv_transactions[i]['amount'] for i in pot), 2)
        for i in pot:
            bank_hints[i] = {'kind': 'savings_pot', 'net': total, 'count': len(pot)}

    _trade_costs(csv_transactions, by_id, missing, extra, bank_hints, app_hints)

    for idx in missing:
        line = csv_transactions[idx]
        if line.get('kind') != 'ipo_refund' or idx in bank_hints:
            continue
        subscription = _ipo_subscription(csv_transactions, idx, set(bank_hints))
        if subscription is None or subscription not in missing or subscription in bank_hints:
            continue
        net = round(csv_transactions[subscription]['amount'] + line['amount'], 2)
        bank_hints[idx] = {'kind': 'ipo', 'with_index': subscription, 'net': net}
        bank_hints[subscription] = {'kind': 'ipo', 'with_index': idx, 'net': net}

    for sys_id in extra:
        row = by_id[sys_id]
        if row.get('is_incoming_transfer') or sys_id in app_hints:
            continue
        key = (row.get('destinataire') or '').strip().lower()
        twin = next((
            other for other in system_transactions
            if other['id'] != sys_id and other['id'] in matched_ids
            and not other.get('is_incoming_transfer')
            and abs(other['amount'] - row['amount']) < AMOUNT_TOLERANCE
            and (other.get('destinataire') or '').strip().lower() == key
            and _within(_system_date(other), _system_date(row))
        ), None)
        if twin:
            app_hints[sys_id] = {'kind': 'duplicate', 'other_id': twin['id'],
                                 'other_date': _system_date(twin)}
            continue
        name = _name_key(row.get('destinataire'))
        for csv_idx in missing:
            line = csv_transactions[csv_idx]
            if csv_idx in bank_hints or not name or _bank_name_key(line) != name:
                continue
            if (line['amount'] > 0) != (row['amount'] > 0):
                continue
            days = _days_apart(line['date'], _system_date(row))
            if days is None or days > DATE_TOLERANCE_DAYS:
                continue
            difference = round(line['amount'] - row['amount'], 2)
            app_hints[sys_id] = {'kind': 'amount_differs', 'csv_index': csv_idx,
                                 'bank_amount': line['amount'], 'difference': difference}
            bank_hints[csv_idx] = {'kind': 'amount_differs', 'system_id': sys_id,
                                   'difference': difference}
            break
    return {'bank': bank_hints, 'app': app_hints}


def balance_check(account_id: int, csv_transactions: List[Dict], start_date: str,
                  end_date: str) -> Optional[Dict[str, Any]]:
    """The statement's balance against the app's, at both ends of the period,
    and the last day they agreed when they no longer do.

    Only when the statement gives a balance on each line. The lines are taken
    in the statement's own order (oldest first), which is the order the
    running balance follows.
    """
    lines = [t for t in csv_transactions if t.get('balance') is not None]
    if not lines:
        return None
    if len(lines) > 1 and lines[0]['date'] > lines[-1]['date']:
        lines = list(reversed(lines))   # a newest-first export

    # The statement's balance at the end of each day, and on the day before
    # the first line.
    by_day: Dict[str, float] = {}
    for line in lines:
        by_day[line['date']] = line['balance']
    first = lines[0]
    day_before = (datetime.strptime(first['date'], '%Y-%m-%d') - timedelta(days=1)).date().isoformat()
    opening = round(first['balance'] - first['amount'], 2)

    start_day = max(start_date, first['date'])
    # The period's last day (the statement's own, at most), even with no line
    # on it: the check, and the stamp taken from it, cover the whole statement.
    end_day = end_date or lines[-1]['date']
    before_start = (datetime.strptime(start_day, '%Y-%m-%d') - timedelta(days=1)).date().isoformat()

    def statement_on(day: str) -> float:
        balance = opening if day < first['date'] else None
        for d in sorted(by_day):
            if d <= day:
                balance = by_day[d]
        return balance if balance is not None else opening

    app_start = db.ledger_balance_on(account_id, before_start)
    if app_start is None:
        return None
    changes = db.ledger_changes_by_day(account_id, before_start, end_day)

    days = sorted(set(d for d in by_day if before_start < d <= end_day) | set(changes))
    app_balance = app_start
    stmt_balance = statement_on(before_start)
    last_agreed = before_start if abs(app_balance - stmt_balance) < AMOUNT_TOLERANCE else None
    for d in days:
        app_balance = round(app_balance + changes.get(d, 0.0), 2)
        stmt_balance = by_day.get(d, stmt_balance)
        if abs(app_balance - stmt_balance) < AMOUNT_TOLERANCE:
            last_agreed = d

    statement_end = statement_on(end_day)
    app_end = db.ledger_balance_on(account_id, end_day)
    difference = round(app_end - statement_end, 2)
    return {
        'start': {
            'date': before_start,
            'statement': statement_on(before_start),
            'app': app_start,
            'difference': round(app_start - statement_on(before_start), 2),
        },
        'date': end_day,
        'statement': statement_end,
        'app': app_end,
        'difference': difference,
        'agrees': abs(difference) < AMOUNT_TOLERANCE,
        'last_agreed': None if abs(difference) < AMOUNT_TOLERANCE else last_agreed,
        'statement_day_before': day_before,
    }


def shares_check(account_id: int, csv_transactions: List[Dict]) -> List[Dict[str, Any]]:
    """Shares bought and sold on the statement against the app's trades, per
    security, for the investment accounts whose trades this account pays.

    The statement names a security by its ISIN; a holding without one is
    recognised by its name ("Bitcoin"). Each bank trade line gets the holding
    it belongs to (`holding_id`, `investment_account_id`), so "Add" can open
    the trade.
    """
    trades = [(i, t) for i, t in enumerate(csv_transactions)
              if t.get('isin') and t.get('quantity') and t.get('kind') in ('buy', 'sell')]
    if not trades:
        return []
    holdings = db.linked_investment_holdings(account_id)

    def holding_for(isin: str, name: str) -> Optional[Dict]:
        for h in holdings:
            if (h.get('isin') or '').upper() == isin:
                return h
        # No ISIN in the app ("Bitcoin" kept as BTC): the same name, one
        # containing the other. A shared word is not enough ("World Fund").
        wanted = re.sub(r'[^a-z0-9]', '', (name or '').lower())
        if len(wanted) < 4:
            return None
        for h in holdings:
            own = re.sub(r'[^a-z0-9]', '', (h.get('name') or '').lower())
            if len(own) >= 4 and (wanted in own or own in wanted):
                return h
        return None

    by_isin: Dict[str, Dict[str, Any]] = {}
    for idx, t in trades:
        entry = by_isin.setdefault(t['isin'], {
            'isin': t['isin'], 'name': t.get('security') or t['isin'],
            'statement_shares': 0.0, 'statement_trades': 0, 'lines': [],
        })
        entry['statement_shares'] += t['quantity'] if t['kind'] == 'buy' else -t['quantity']
        entry['statement_trades'] += 1
        entry['lines'].append(idx)

    dates = [t['date'] for _, t in trades]
    start, end = min(dates), max(dates)
    out = []
    for isin, entry in by_isin.items():
        holding = holding_for(isin, entry['name'])
        app = {'shares': 0.0, 'trades': 0}
        if holding:
            app = db.shares_traded([holding['holding_id']], start, end).get(
                holding['holding_id'], app)
            entry['name'] = holding.get('name') or entry['name']
            for idx in entry['lines']:
                csv_transactions[idx]['holding_id'] = holding['holding_id']
                csv_transactions[idx]['investment_account_id'] = holding['account_id']
        out.append({
            'isin': isin,
            'name': entry['name'],
            'holding_id': holding['holding_id'] if holding else None,
            'account_name': holding['account_name'] if holding else None,
            'statement_shares': round(entry['statement_shares'], 6),
            'statement_trades': entry['statement_trades'],
            'app_shares': round(app['shares'], 6),
            'app_trades': app['trades'],
            'difference': round(app['shares'] - entry['statement_shares'], 6),
            'period_start': start,
            'period_end': end,
        })
    return sorted(out, key=lambda e: e['name'].lower())


def _read_upload(raw: bytes, filename: str, account: Dict, profile_id: Optional[int]):
    """The statement's lines, from a CSV (saved layout or built-in) or a PDF.

    Returns (lines, parse_errors, statement) where statement holds what a PDF
    says about itself (bank, period, balances), else None.
    """
    if statement_readers.is_pdf(raw):
        try:
            statement = statement_readers.read_statement(raw)
        except statement_readers.StatementError as e:
            raise HTTPException(status_code=400, detail=str(e))
        lines = statement.pop('lines')
        return lines, [], statement

    if not (filename or '').lower().endswith('.csv'):
        raise HTTPException(status_code=400,
                            detail="Choose your bank's CSV file, or the PDF statement of Trade Republic or Caisse d'Épargne")
    file_content = _decode_csv(raw)
    if len(file_content.strip().split('\n')) < 2:
        raise HTTPException(status_code=400, detail="CSV file appears to be empty")

    # Separated by semicolons, in two amount columns: no saved layout can
    # describe it, so it is recognised before they are looked up.
    if not profile_id and statement_readers.is_caisse_epargne_csv(file_content):
        try:
            statement = statement_readers.read_caisse_epargne_csv(file_content, filename)
        except statement_readers.StatementError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return statement.pop('lines'), [], statement

    profile = None
    if profile_id:
        profile = db.get_import_profile(profile_id)
        if not profile:
            raise HTTPException(status_code=404, detail="Import profile not found")
    else:
        reader = csv.DictReader(StringIO(file_content))
        profile = db.find_import_profile_by_headers(reader.fieldnames or [])

    if profile:
        lines, errors = parse_csv_with_profile(file_content, profile)
    elif statement_readers.is_revolut(csv.DictReader(StringIO(file_content)).fieldnames):
        # Every currency of the account in one file: read as a statement of
        # several accounts (see statement_readers.read_revolut).
        try:
            statement = statement_readers.read_revolut(file_content, filename)
        except statement_readers.StatementError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return statement.pop('lines'), [], statement
    else:
        lines, errors = parse_csv_rows(file_content, account.get('currency'))
    if not lines and not errors:
        raise HTTPException(
            status_code=400,
            detail="No rows could be read. Use Inspect to map this bank's columns first.",
        )
    return lines, errors, None


def _next_day(day: str) -> str:
    return (datetime.strptime(day, '%Y-%m-%d') + timedelta(days=1)).date().isoformat()


def _resolve_period(account_id: int, statement: Optional[Dict], lines: List[Dict],
                    start_date: Optional[str], end_date: Optional[str]) -> tuple:
    """The days to compare. Without dates: from the day after the last check
    that agreed (else the statement's first day) to the statement's last day.
    Never outside the statement: before its first day the app's lines have
    nothing to be compared with, and past its last day every new line would
    look missing from the bank."""
    dates = sorted(t['date'] for t in lines)
    first_day = (statement or {}).get('period_start') or (dates[0] if dates else None)
    last_day = (statement or {}).get('period_end') or (dates[-1] if dates else None)
    if not start_date:
        check = db.latest_matching_validation(account_id)
        start_date = _next_day(check['validation_date']) if check else first_day
    if first_day and start_date and start_date < first_day:
        start_date = first_day
    if not end_date or (last_day and end_date > last_day):
        end_date = last_day
    if not start_date or not end_date:
        raise HTTPException(status_code=400, detail="No dated lines in this statement")
    if start_date > end_date:
        raise HTTPException(
            status_code=400,
            detail=f"Nothing to compare: the statement ends on {end_date}, "
                   f"before the start date {start_date}.")
    return start_date, end_date


# ── A statement that covers several accounts (Caisse d'Épargne) ──────────────
# The bank names each account by its number. Which app account it is, is
# remembered once chosen (preference STATEMENT_ACCOUNTS_KEY: number → account
# id); before that, it is guessed from the bank's name for it.
STATEMENT_ACCOUNTS_KEY = 'statement_accounts'

# The bank's name for a kind of account, and the words an app account of that
# kind has in its name.
_ACCOUNT_KINDS = [
    (r'\bLIV(RET)?\.?\s*A\b', ('livret a', 'liv a')),
    (r'\bL\.?\s*E\.?\s*L\b', ('lel', 'epargne logement')),
    (r'\bP\.?\s*E\.?\s*L\b', ('pel', 'plan epargne logement')),
    (r'\bL\.?\s*D\.?\s*D\.?\s*S?\b', ('ldd', 'ldds')),
    (r'\bL\.?\s*E\.?\s*P\b', ('lep',)),
    (r'\bPEA\b', ('pea',)),
]


def _plain(text: Optional[str]) -> str:
    import unicodedata
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(c for c in text if not unicodedata.combining(c)).lower()
    return ' '.join(re.findall(r'[a-z0-9]+', text))


def _dividend_securities(account_id: int, csv_transactions: List[Dict]) -> None:
    """A dividend or its tax names its security by ISIN only (2.73.0): the
    holding with that ISIN in an investment account paid from this one gives
    its name, and for a dividend the shares held on that day, so "Add" opens
    the dividend. Buys and sales are found by shares_check."""
    lines = [t for t in csv_transactions if t.get('isin') and t.get('kind') in ('dividend', 'tax')]
    if not lines:
        return
    by_isin = {(h.get('isin') or '').upper(): h
               for h in db.linked_investment_holdings(account_id) if h.get('isin')}
    for line in lines:
        holding = by_isin.get(line['isin'].upper())
        if not holding:
            continue
        line['security'] = holding['name']
        line['holding_id'] = holding['holding_id']
        line['investment_account_id'] = holding['account_id']
        if line['kind'] == 'dividend':
            # The shares bought less sold up to that day; a holding entered
            # without trades keeps its own quantity.
            traded = db.shares_traded([holding['holding_id']], '0001-01-01', line['date']).get(
                holding['holding_id'], {})
            line['shares_held'] = round(traded['shares'] if traded.get('trades')
                                        else holding.get('quantity') or 0, 6)


def _on_other_accounts(account: Dict, csv_transactions: List[Dict], missing: List[int],
                       hints: Dict[int, Dict], start: str, end: str) -> Dict[int, Dict]:
    """A bank line missing here that is in the app on another account (2.72.0):
    the same amount, in the same currency, within DATE_TOLERANCE_DAYS, not a
    transfer or a trade (those belong on two accounts). A purchase entered on
    the other Trade Republic account was searched for in vain."""
    window = lambda day, days: (datetime.fromisoformat(day) + timedelta(days=days)).date().isoformat()
    rows = [t for t in db.get_transactions({'start_date': window(start, -DATE_TOLERANCE_DAYS),
                                            'end_date': window(end, DATE_TOLERANCE_DAYS)})
            if t['account_id'] != account['id']
            and t.get('account_currency') == account.get('currency')
            and t.get('origin') not in ('transfer', 'trade', 'loan_payment')]
    found, taken = {}, set()
    for idx in missing:
        if idx in hints:
            continue
        line = csv_transactions[idx]
        near = [t for t in rows if t['id'] not in taken
                and abs(t['amount'] - line['amount']) < 0.005
                and _within(t['transaction_date'], line['date'])]
        if near:
            row = min(near, key=lambda t: _days_apart(t['transaction_date'], line['date']) or 0)
            taken.add(row['id'])
            found[idx] = {'kind': 'other_account', 'system_id': row['id'],
                          'account_name': row['account_name'], 'transaction': row}
    return found


_IBAN = re.compile(r'\b([A-Z]{2}\d{2}[A-Z0-9]{11,30})\b')


def _transfer_account(line: Dict) -> Optional[int]:
    """The app account on the other side of a transfer line (2.71.0), from
    the IBAN the bank writes in it ("Outgoing transfer for NAME (DE…5452)",
    Trade Republic) and the endings typed on the accounts."""
    if line.get('kind') not in (None, 'transfer_in', 'transfer_out'):
        return None
    found = _IBAN.search(line.get('description') or '')
    if not found:
        return None
    iban = found.group(1)
    # A French IBAN ends with the 2-digit RIB key, after the account number.
    if iban[:2] in ('FR', 'MC'):
        iban = iban[:-2]
    return db.account_by_ending(iban)


def _known_account(number: str, saved: Dict[str, int]) -> Optional[int]:
    """The app account a statement's account number is: the account whose
    ending it has (2.69.0), else the one chosen before (kept by its last 4
    digits since 2.69.0)."""
    return db.account_by_ending(number) or saved.get(short_number(number))


def _saved_statement_accounts() -> Dict[str, int]:
    try:
        saved = json.loads(db.get_preference(STATEMENT_ACCOUNTS_KEY, '') or '{}')
        return {str(k): int(v) for k, v in saved.items() if v}
    except (ValueError, TypeError, AttributeError):
        return {}


def _save_statement_account(number: str, account_id: Optional[int]) -> None:
    saved = _saved_statement_accounts()
    number = short_number(number)
    # One app account per bank account: a new choice replaces an older one.
    saved = {n: a for n, a in saved.items() if n != number and a != account_id}
    if account_id:
        saved[number] = account_id
    db.set_preference(STATEMENT_ACCOUNTS_KEY, json.dumps(saved))


def _guess_account(entry: Dict, account: Dict, accounts: List[Dict]) -> Optional[Dict]:
    """The app account a bank account of the statement is; only when exactly
    one fits.

    - A Revolut currency ("Revolut NOK"): the account of that currency at the
      same bank as the one compared, a current one (not savings, not
      investment), whoever it is for.
    - A Caisse d'Épargne name ("LIV.A EN CPTE" → "Livret A"): among the
      accounts of the same person, at the same bank when set.
    """
    if entry.get('currency'):
        if not account.get('bank_id'):
            return None
        fits = [a for a in accounts
                if a.get('bank_id') == account['bank_id']
                and (a.get('currency') or '').upper() == entry['currency']
                and a.get('account_type') not in ('savings', 'investment')]
        return fits[0] if len(fits) == 1 else None
    label = entry.get('label') or ''
    words = next((w for pattern, w in _ACCOUNT_KINDS if re.search(pattern, label.upper())), None)
    if not words:
        return None
    pool = [a for a in accounts
            if a.get('owner_id') == account.get('owner_id') and a.get('account_type') != 'investment']
    same_bank = [a for a in pool if account.get('bank_id') and a.get('bank_id') == account.get('bank_id')]
    pool = same_bank or pool
    fits = [a for a in pool
            if any(re.search(rf'\b{re.escape(w)}\b', _plain(a.get('name'))) for w in words)]
    return fits[0] if len(fits) == 1 else None


def _statement_accounts(account: Dict, statement: Optional[Dict]) -> List[Dict[str, Any]]:
    """Each account of the statement, with the app account it is (saved,
    guessed, or the account being compared for the lines taken from it)."""
    if not statement or not statement.get('accounts'):
        return []
    saved = _saved_statement_accounts()
    accounts = db.get_accounts()
    by_id = {a['id']: a for a in accounts}
    out = []
    for entry in statement['accounts']:
        number = entry['number']
        app = by_id.get(_known_account(number, saved))
        how = 'saved' if app else None
        if not app and number == statement.get('account_number'):
            app, how = account, 'compared'
        if not app:
            app = _guess_account(entry, account, accounts)
            how = 'guessed' if app else None
        out.append({**entry, 'app_account_id': app['id'] if app else None,
                    'app_account_name': app['name'] if app else None, 'how': how})
    return out


def _lines_for_account(account: Dict, statement: Optional[Dict], lines: List[Dict]) -> List[Dict]:
    """The lines of the account being compared, in a statement that covers
    several: the section of the bank account saved for it or recognised by its
    name ("LIV.A" for "Livret A"), else the first section that is no other app
    account. None when the account did not move that month. Sets the statement's own
    `account_number`, balances and `sections` (without their lines)."""
    if not statement or not statement.get('sections'):
        return lines
    sections = statement['sections']
    saved = _saved_statement_accounts()
    accounts = db.get_accounts()

    def owner_of(entry: Dict) -> Optional[int]:
        known = _known_account(entry['number'], saved)
        if known:
            return known
        guessed = _guess_account(entry, account, accounts)
        return guessed['id'] if guessed else None

    # The bank account that is this one, saved or recognised by its name.
    mine = next((e['number'] for e in statement.get('accounts', [])
                 if owner_of(e) == account['id']), None)
    mine = mine or next((s['number'] for s in sections if owner_of(s) == account['id']), None)
    if mine:
        chosen = next((s for s in sections if s['number'] == mine), None)
    else:
        # Else the first account of the statement that is no other one, in
        # the account's currency when the statement says it.
        currency = (account.get('currency') or '').upper()
        chosen = next((s for s in sections if owner_of(s) is None
                       and (not s.get('currency') or s['currency'] == currency)), None)
    statement['sections'] = [{k: v for k, v in s.items() if k != 'lines'} for s in sections]
    if chosen is None:
        # The account did not move this month: no lines, its balance is in the summary.
        statement.update(account_number=mine, opening_balance=None, closing_balance=None)
        return []
    statement.update(account_number=chosen['number'], opening_balance=chosen['opening_balance'],
                     closing_balance=chosen['closing_balance'])
    return chosen['lines']


def accounts_check(account: Dict, statement: Optional[Dict]) -> List[Dict[str, Any]]:
    """The statement's summary (each account's balance on its last day)
    against the app's balance of the account it is, on that day."""
    out = []
    for entry in _statement_accounts(account, statement):
        app_balance = (db.ledger_balance_on(entry['app_account_id'], entry['date'])
                       if entry['app_account_id'] and entry.get('date') else None)
        difference = None if app_balance is None else round(app_balance - entry['balance'], 2)
        check = (db.latest_matching_validation(entry['app_account_id'])
                 if entry['app_account_id'] else None)
        out.append({
            **entry,
            'app_balance': app_balance,
            'difference': difference,
            'agrees': difference is not None and abs(difference) < AMOUNT_TOLERANCE,
            'checked_on': check['validation_date'] if check else None,
        })
    return out


def _compare(account: Dict, all_transactions: List[Dict], start_date: str, end_date: str) -> tuple:
    """The statement's lines against the account's over some days: the bank's
    lines, the app's, what matched and why the others did not."""
    account_id = account['id']
    csv_transactions = [tx for tx in all_transactions if start_date <= tx['date'] <= end_date]
    for tx in csv_transactions:
        other = _transfer_account(tx)
        if other and other != account_id:
            tx['other_account_id'] = other
            tx['other_account_name'] = (db.get_account(other) or {}).get('name')

    system_transactions = db.get_transactions({
        'account_id': account_id,
        'start_date': start_date,
        'end_date': end_date
    })

    # Transfers from before transfers had two rows: one row on the sending
    # account, none on this one. Show its receiving side here. A transfer with
    # two rows already has its own row on this account (linked_transfer_id):
    # adding it again counted every incoming transfer twice.
    legacy_incoming = [
        t for t in db.get_transactions({
            'transfer_account_id': account_id,
            'start_date': start_date,
            'end_date': end_date
        })
        if not t.get('linked_transfer_id') and t.get('account_id') != account_id
    ]
    for transfer in legacy_incoming:
        system_transactions.append({
            'id': transfer['id'],
            'transaction_date': transfer.get('transaction_date') or transfer.get('date'),
            'amount': -transfer['amount'],
            'type_name': 'Transfer',
            'subtype_name': 'Incoming Transfer',
            'destinataire': transfer.get('destinataire'),
            'description': f"Transfer from {transfer.get('account_name', 'another account')}",
            'tags': transfer.get('tags'),
            'is_incoming_transfer': True,
            'source_account_id': transfer.get('account_id'),
            'source_account_name': transfer.get('account_name'),
        })

    groups = db.get_linked_row_groups()
    trades = db.trades_of_rows([t['id'] for t in system_transactions if t.get('trade_id')])
    for system_tx in system_transactions:
        system_tx['group_key'] = groups.get(system_tx['id'])
        trade = trades.get(system_tx['id'])
        if trade and not system_tx.get('is_incoming_transfer'):
            system_tx['investment_account_id'] = trade['investment_account_id']
            system_tx['investment_account_name'] = trade['investment_account_name']
            system_tx['trade_type'] = trade['trade_type']
    _dividend_securities(account_id, csv_transactions)
    match_result = match_transactions(csv_transactions, system_transactions)
    hints = explain_unmatched(csv_transactions, system_transactions, match_result)
    hints['bank'].update(_on_other_accounts(account, csv_transactions, match_result['missing_from_system'],
                                            hints['bank'], start_date, end_date))
    return csv_transactions, system_transactions, match_result, hints


def _before_the_start(account: Dict, all_transactions: List[Dict], statement: Optional[Dict],
                      start_date: str, end_date: str) -> Optional[Dict[str, Any]]:
    """What made the balances differ before the days compared (2.81.0).

    The comparison starts after the last check that agreed, so a line added
    later with an older date was never looked at: a transfer entered twice,
    eight months back, only showed as "check the opening balance". The rest of
    the statement is compared too, and the lines left over there are named.
    None when the balances agreed at the start, or nothing comes before it.
    """
    dates = [t['date'] for t in all_transactions]
    first_day = (statement or {}).get('period_start') or min(dates)
    # Lines before the opening date count for nothing in the balance.
    first_day = max(first_day, account.get('opening_date') or first_day)
    day_before = (datetime.strptime(start_date, '%Y-%m-%d') - timedelta(days=1)).date().isoformat()
    if first_day > day_before:
        return None
    check = balance_check(account['id'], all_transactions, first_day, day_before)
    if check is None or check['agrees']:
        return None

    # Compared up to the end of the statement, so that a line entered just
    # before the start and booked by the bank just after it still matches.
    bank, app, result, hints = _compare(account, all_transactions, first_day, end_date)
    missing = set(result['missing_from_system'])
    extra = set(result['not_in_csv'])
    counted = [t for t in app if t.get('confirmed', 1) and _system_date(t) <= day_before]
    # What matched lines still add: booked on the other side of the start, or
    # a few cents apart. No line is to blame for it.
    matched_gap = (sum(t['amount'] for t in counted if t['id'] not in extra)
                   - sum(t['amount'] for i, t in enumerate(bank)
                         if i not in missing and t['date'] <= day_before))
    already = check['start']['difference']
    to_explain = round(check['difference'] - matched_gap, 2)
    if abs(to_explain) < AMOUNT_TOLERANCE:
        return None

    lines = []
    for row in counted:
        if row['id'] not in extra:
            continue
        # Another line of the same amount around that day, which the bank did
        # show: one of the two is probably the same money entered twice.
        twin = next((t for t in app if t['id'] != row['id'] and t['id'] not in extra
                     and abs(t['amount'] - row['amount']) < AMOUNT_TOLERANCE
                     and _within(_system_date(t), _system_date(row))), None)
        lines.append({'side': 'app', 'date': _system_date(row), 'amount': row['amount'],
                      'effect': row['amount'], 'name': row.get('destinataire') or row.get('description'),
                      'transaction': row, 'twin': twin})
    for idx in sorted(missing):
        line = bank[idx]
        # Money sent and sent back needs nothing in the app.
        if line['date'] > day_before or hints['bank'].get(idx, {}).get('kind') == 'cancels_out':
            continue
        lines.append({'side': 'bank', 'date': line['date'], 'amount': line['amount'],
                      'effect': -line['amount'], 'name': line.get('description'),
                      'transaction': None, 'twin': None})

    left = round(to_explain - already, 2)
    # One line that comes to exactly the difference is the one to look at;
    # the others, which cancel out between them, would only hide it.
    exact = [l for l in lines if abs(l['effect'] - left) < AMOUNT_TOLERANCE]
    if abs(left) < AMOUNT_TOLERANCE:
        lines = []
    elif len(exact) == 1:
        lines = exact
    lines.sort(key=lambda l: l['date'])
    return {
        'start': first_day,
        'end': day_before,
        'difference': to_explain,
        # Already there before the statement's first day.
        'already': already,
        'lines': lines,
        'unexplained': round(left - sum(l['effect'] for l in lines), 2),
    }


@router.post("/upload")
def upload_csv(
    account_id: int,
    # Both optional: from the day after the last good check (else the
    # statement's first day) to the statement's last day.
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    file: UploadFile = File(...),
    # Optional: force a saved layout. Omitted, the matching profile is looked up
    # from the file's own headers, then the two built-in layouts are tried.
    profile_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """
    Read a bank statement (CSV, or the PDF of Trade Republic or Caisse
    d'Épargne) and compare it with the account's lines over a period.
    """
    account = db.get_account(account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")

    all_transactions, parse_errors, statement = _read_upload(
        file.file.read(), file.filename, account, profile_id)

    all_transactions = _lines_for_account(account, statement, all_transactions)
    start_date, end_date = _resolve_period(account_id, statement, all_transactions,
                                           start_date, end_date)

    csv_transactions, system_transactions, match_result, hints = _compare(
        account, all_transactions, start_date, end_date)
    shares = shares_check(account_id, csv_transactions)
    # An investment account is worth its holdings, not its lines.
    balance = (None if account.get('account_type') == 'investment'
               else balance_check(account_id, csv_transactions, start_date, end_date))

    earlier = (_before_the_start(account, all_transactions, statement, start_date, end_date)
               if balance and not balance['agrees'] else None)

    csv_ending_balance = balance['statement'] if balance else None
    summary_accounts = accounts_check(account, statement)

    by_id = {t['id']: t for t in system_transactions}
    match_details = []
    for m in match_result['matched']:
        csv_tx = csv_transactions[m['csv_index']]
        sys_tx = by_id.get(m['system_id'])
        match_details.append({
            'csv_index': m['csv_index'],
            'csv_date': csv_tx['date'],
            'csv_amount': csv_tx['amount'],
            'csv_description': (csv_tx.get('description') or '')[:50],
            'system_id': m['system_id'],
            'system_date': (sys_tx.get('transaction_date') or sys_tx.get('date')) if sys_tx else None,
            'system_amount': sys_tx['amount'] if sys_tx else None,
            'system_destinataire': (sys_tx.get('destinataire') or '')[:50] if sys_tx else None,
            'date_mismatch': m['date_mismatch'],
            'days_difference': m['days_difference'],
            'combined': m.get('combined', False),
            'purchases': m.get('purchases'),
            'purchases_account': m.get('purchases_account'),
            'purchases_total': m.get('purchases_total'),
            'fee_apart': m.get('fee_apart'),
            'savings_pot': m.get('savings_pot'),
        })

    return {
        'statement': statement,
        'period': {'start': start_date, 'end': end_date},
        'csv_transactions': csv_transactions,
        'system_transactions': system_transactions,
        'matched': match_result['matched'],
        'match_details': match_details,
        'missing_from_system': match_result['missing_from_system'],
        'not_in_csv': match_result['not_in_csv'],
        'hints': {
            'bank': {str(k): v for k, v in hints['bank'].items()},
            'app': {str(k): v for k, v in hints['app'].items()},
        },
        'balance_check': balance,
        'before_start': earlier,
        'shares_check': shares,
        'accounts_check': summary_accounts,
        'csv_ending_balance': csv_ending_balance,
        'parse_errors': parse_errors,
        'summary': {
            'total_csv': len(csv_transactions),
            'total_system': len(system_transactions),
            'matched': len(match_result['matched']),
            'exact_matches': match_result.get('exact_matches', 0),
            'date_mismatch_matches': match_result.get('date_mismatch_matches', 0),
            'missing': len(match_result['missing_from_system']),
            'extra': len(match_result['not_in_csv']),
            'parse_errors': len(parse_errors)
        }
    }


@router.post("/preview")
def preview_statement(
    account_id: int,
    file: UploadFile = File(...),
    profile_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """What a statement covers, read as soon as the file is chosen: the bank,
    its first and last day, and the days the comparison will take."""
    account = db.get_account(account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    lines, parse_errors, statement = _read_upload(file.file.read(), file.filename, account, profile_id)
    lines = _lines_for_account(account, statement, lines)
    dates = sorted(t['date'] for t in lines)
    start, end = _resolve_period(account_id, statement, lines, None, None)
    check = db.latest_matching_validation(account_id)
    return {
        'bank': (statement or {}).get('bank'),
        'first_day': (statement or {}).get('period_start') or (dates[0] if dates else None),
        'last_day': (statement or {}).get('period_end') or (dates[-1] if dates else None),
        'lines': len(lines),
        'start': start,
        'end': end,
        'last_check': check['validation_date'] if check else None,
        'other_accounts': len((statement or {}).get('accounts') or []),
    }


class StatementAccountIn(BaseModel):
    number: str
    # None: forget the choice.
    account_id: Optional[int] = None


@router.post("/statement-accounts")
def save_statement_account(data: StatementAccountIn,
                           current_user: User = Depends(get_current_user)):
    """Remember which app account a bank account number is."""
    if not re.fullmatch(r'[A-Za-z0-9-]{5,40}', data.number):
        raise HTTPException(status_code=400, detail="Not an account number")
    if data.account_id is not None and not db.get_account(data.account_id):
        raise HTTPException(status_code=404, detail="Account not found")
    _save_statement_account(data.number, data.account_id)
    return {'number': data.number, 'account_id': data.account_id}


class TradeCostIn(BaseModel):
    trade_id: int
    amount: float
    # 'fees' or 'tax': the person's choice; TRADE_COST_RULE only suggests.
    add_as: str


@router.post("/trade-cost")
def add_trade_cost(data: TradeCostIn, current_user: User = Depends(get_current_user)):
    """Add the tax or fees a trade was entered without (the difference with
    the bank), through the same update as the trade window."""
    if data.add_as not in ('fees', 'tax'):
        raise HTTPException(status_code=400, detail="Add it as fees or as tax")
    if not (0 < data.amount <= 1000):
        raise HTTPException(status_code=400, detail="The amount to add is not plausible")
    with db.db_connection(commit=False) as conn:
        trade = conn.execute("SELECT * FROM investment_transactions WHERE id = ?",
                             (data.trade_id,)).fetchone()
    if not trade:
        raise HTTPException(status_code=404, detail="Trade not found")
    trade = dict(trade)
    if trade['transaction_type'] != 'buy':
        raise HTTPException(status_code=400, detail="Only a purchase can be completed here")
    update = {k: trade[k] for k in ('holding_id', 'transaction_type', 'transaction_date', 'shares',
                                    'price_per_share', 'total_amount', 'fees', 'tax', 'currency',
                                    'notes')}
    update[data.add_as] = round((update[data.add_as] or 0.0) + data.amount, 2)
    try:
        if not db.update_investment_transaction(data.trade_id, update):
            raise HTTPException(status_code=404, detail="Trade not found")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"message": f"{data.amount:.2f} added as {data.add_as}", data.add_as: update[data.add_as]}


@router.post("/flag/{transaction_id}")
def flag_transaction(
    transaction_id: int,
    current_user: User = Depends(get_current_user)
):
    """
    Add 'needs-verification' tag to a transaction.
    """
    transaction = db.get_transaction(transaction_id)
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")

    # Get existing tags and add new one
    existing_tags = transaction.get('tags', '') or ''
    tag_list = [t.strip() for t in existing_tags.split(',') if t.strip()]

    if 'needs-verification' not in tag_list:
        tag_list.append('needs-verification')

    new_tags = ', '.join(tag_list)

    # Update transaction with new tags
    success = db.update_transaction(transaction_id, {'tags': new_tags})
    if not success:
        raise HTTPException(status_code=400, detail="Failed to flag transaction")

    return {"message": "Transaction flagged for verification", "tags": new_tags}


@router.post("/complete")
def complete_reconciliation(
    data: ReconciliationComplete,
    current_user: User = Depends(get_current_user)
):
    """
    Complete reconciliation by creating a balance validation record.
    """
    account = db.get_account(data.account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")

    # The app's balance on the statement's day, not today's: lines entered
    # since would otherwise make a good statement look wrong, and the stamp is
    # where the next import starts.
    system_balance = db.ledger_balance_on(data.account_id, data.validation_date)
    if system_balance is None or account.get('account_type') == 'investment':
        system_balance = account['balance']
    notes = ("Bank statement: balance in the summary of all accounts" if data.from_summary
             else f"Bank statement: {data.matched_count} matched, {data.added_count} added, "
                  f"{data.flagged_count} flagged")

    validation_data = {
        'account_id': data.account_id,
        'validation_date': data.validation_date,
        'system_balance': system_balance,
        'actual_balance': data.actual_balance,
        'notes': notes
    }

    validation_id = db.add_balance_validation(validation_data)

    if not validation_id:
        raise HTTPException(status_code=400, detail="Failed to create validation record")

    # This stamp may be the last thing the month close waited for.
    month_close.check_and_send(db)

    return {
        "message": "Reconciliation completed",
        "validation_id": validation_id,
        "is_match": abs(data.actual_balance - system_balance) < 0.01,
        "difference": data.actual_balance - system_balance
    }


# ── import profiles ──────────────────────────────────────────────────────────

class ImportProfileIn(BaseModel):
    name: str
    headers: List[str]
    column_map: Dict[str, str]
    amount_format: str = "european"
    date_format: Optional[str] = None
    invert_amount: bool = False
    row_filter: Optional[Dict[str, List[str]]] = None


@router.post("/inspect")
def inspect_csv(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    """Read a CSV's shape without importing anything.

    Returns its columns, a few sample rows, and the saved profile that matches —
    so the UI can either go straight to reconciling or ask the user which column
    means what.
    """
    if not file.filename.endswith(".csv"):
        raise HTTPException(status_code=400, detail="File must be a CSV")

    raw = file.file.read()
    content = _decode_csv(raw)

    reader = csv.DictReader(StringIO(content))
    headers = [h for h in (reader.fieldnames or []) if h and h.strip()]
    if not headers:
        raise HTTPException(status_code=400, detail="No column headers found in the file")

    samples = []
    for row in reader:
        samples.append({h: (row.get(h) or "") for h in headers})
        if len(samples) >= 5:
            break

    profile = db.find_import_profile_by_headers(headers)

    return {
        # A layout the app reads by itself, without a saved profile.
        "builtin": ("Caisse d'Épargne" if statement_readers.is_caisse_epargne_csv(content)
                    else "Revolut" if not profile and statement_readers.is_revolut(headers)
                    else None),
        "headers": headers,
        "sample_rows": samples,
        "mappable_fields": MAPPABLE_FIELDS,
        "matched_profile": profile,
        # A guess to pre-fill the mapping form; the user confirms or corrects it.
        "suggested_map": _suggest_column_map(headers),
    }


@router.post("/profiles")
def save_import_profile(
    profile: ImportProfileIn,
    current_user: User = Depends(get_current_user),
):
    """Remember a bank's column layout so the next import needs no setup."""
    try:
        profile_id = db.save_import_profile(profile.model_dump())
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"message": "Import profile saved", "profile": db.get_import_profile(profile_id)}
