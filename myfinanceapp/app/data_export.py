"""
"Download all my data": everything entered in the app, as spreadsheet files.

A zip of CSV files, one per table, read from a snapshot of the database (the
SQLite online backup, as backups do: the live database is in WAL mode). Plus a
readable `transactions.csv` with names instead of ids, and a README.

Sign-in data and stored settings are left out: users and their password
hashes, two-factor secrets, phone keys, sign-in history, and the preferences
table, which holds the WebDAV address and user name among others. Every table
must be listed in INCLUDED or EXCLUDED: test_release_2_30_0 fails on a new
table until it is sorted, so a new table of secrets cannot slip into the
export.
"""
import csv
import io
import sqlite3
import zipfile
from datetime import datetime
from typing import Dict, List, Tuple

#: Tables exported as they are, and what each holds (for the README).
INCLUDED: Dict[str, str] = {
    'accounts': 'Your accounts: bank, type, currency, owner, opening balance',
    'banks': 'Banks',
    'owners': 'The people accounts belong to',
    'currencies': 'Currencies and their rate to the euro',
    'exchange_rate_history': 'Exchange rates by date',
    'transactions': 'Every line, with ids (see transactions_readable.csv for names)',
    'transaction_types': 'Categories',
    'transaction_subtypes': 'Subcategories',
    'recipients': 'Shops and people paid',
    'budgets': 'Budgets',
    'envelopes': 'Envelopes (savings goals)',
    'envelope_transactions': 'Money put into or taken from envelopes',
    'debts': 'Loans and debts',
    'debt_payments': 'Loan payments',
    'securities': 'Investments: shares, funds, bonds',
    'investment_holdings': 'What each investment account holds',
    'investment_transactions': 'Buys, sales and dividends',
    'price_history': 'Investment prices by date',
    'work_profiles': 'Work Hours settings',
    'import_profiles': 'Saved bank statement layouts',
    'category_rules': 'Your rules: which shop goes to which subcategory',
    'balance_validations': 'Balance checks you recorded',
    'month_close_ticks': 'Who said "I\'ve added all my lines" for which month',
    'month_close_account_checks': 'Accounts checked by hand, by whom, for which month',
}

#: Tables never exported, and why.
EXCLUDED: Dict[str, str] = {
    'users': 'sign-in names and password hashes',
    'mfa_backup_codes': 'two-factor backup codes',
    'device_keys': 'phone access keys',
    'login_history': 'sign-in history',
    'user_preferences': 'settings, including stored addresses and user names',
    'captured_notifications': 'raw phone notifications (administrators see them in the app)',
    'phone_proposals': 'what the phone notifications proposed (their text, as above)',
    'phone_links': 'cards and people paired with accounts from the phone review',
    'notifications': 'alerts, worked out from the data',
    'notification_reads': 'which alerts were read',
}

_READABLE_TRANSACTIONS = """
    SELECT t.transaction_date AS date,
           a.name AS account,
           o.name AS owner,
           tt.name AS category,
           ts.name AS subcategory,
           tt.category AS kind,
           t.destinataire AS shop_or_person,
           t.amount AS amount,
           t.currency AS currency,
           ta.name AS other_account,
           t.description AS note,
           t.tags AS tags,
           CASE WHEN t.confirmed = 1 THEN 'yes' ELSE 'no' END AS confirmed
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      LEFT JOIN owners o ON o.id = a.owner_id
      LEFT JOIN transaction_types tt ON tt.id = t.type_id
      LEFT JOIN transaction_subtypes ts ON ts.id = t.subtype_id
      LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
     ORDER BY t.transaction_date, t.id
"""


def _snapshot(db_path: str) -> sqlite3.Connection:
    """A consistent in-memory copy of the live database."""
    source = sqlite3.connect(db_path)
    try:
        copy = sqlite3.connect(':memory:')
        source.backup(copy)
    finally:
        source.close()
    return copy


def table_names(conn: sqlite3.Connection) -> List[str]:
    return [row[0] for row in conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]


def _csv(cursor: sqlite3.Cursor) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([col[0] for col in cursor.description])
    writer.writerows(cursor)
    # The byte order mark makes Excel read the accents correctly.
    return ('﻿' + out.getvalue()).encode('utf-8')


def _readme(version: str, files: List[Tuple[str, str]], when: str) -> str:
    lines = [
        'MyFinance: all your data',
        f'Made on {when} by MyFinance {version}.',
        '',
        'Each file opens in Excel or LibreOffice. Amounts use a dot for decimals;',
        'money out is negative, money in positive. Dates are year-month-day.',
        '',
        'Files:',
    ]
    lines += [f'  {name:<32} {what}' for name, what in files]
    lines += ['', 'Not included: ' + '; '.join(EXCLUDED.values()) + '.', '']
    return '\n'.join(lines)


def build_export(db_path: str, version: str) -> Tuple[str, bytes]:
    """The zip's file name and its bytes."""
    now = datetime.now()
    conn = _snapshot(db_path)
    try:
        present = set(table_names(conn))
        files: List[Tuple[str, str]] = []
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
            archive.writestr('transactions_readable.csv', _csv(conn.execute(_READABLE_TRANSACTIONS)))
            files.append(('transactions_readable.csv', 'Every line, with account, category and owner names'))
            for table, what in INCLUDED.items():
                if table not in present:
                    continue
                archive.writestr(f'tables/{table}.csv', _csv(conn.execute(f'SELECT * FROM "{table}"')))
                files.append((f'tables/{table}.csv', what))
            archive.writestr('README.txt', _readme(version, files, now.strftime('%Y-%m-%d %H:%M')))
        return f'myfinance-data-{now.strftime("%Y-%m-%d")}.zip', buffer.getvalue()
    finally:
        conn.close()
