"""
Payments read from the phone (2.44.0): each collected notification becomes a
proposal, reviewed before anything is added.

- `process_new(db)` reads every notification that has no proposal yet
  (phone_reader.read) and stores what it proposes. A "Confirm payment" is a
  security check, not a payment: dropped. The same card payment reported by
  Trade Republic and Google Wallet (same person, same amount in euros or in
  the currency paid, within MERGE_MINUTES) is one proposal: the other is
  merged into it. A notification an app shows again (same key and wording,
  within MERGE_MINUTES) is merged into the first.
- `view(db, proposal)` adds what the review needs, worked out on reading so it
  follows what was learnt since: the account (from the pairings in
  phone_links), the category (a rule, else the shop's history), the loan or
  account a person's transfers go to, the holding and an estimate of shares,
  and a line that looks already entered (same account and amount, within
  DUPLICATE_DAYS).
- Nothing here writes a line: the API (backend/api/phone.py) does, through the
  same routes as the add window, once the proposal is approved.
"""
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from phone_reader import GOOGLE_WALLET, SAMSUNG_WALLET, TRADE_REPUBLIC, read

MERGE_MINUTES = 10
DUPLICATE_DAYS = 5

APP_NAMES = {TRADE_REPUBLIC: 'Trade Republic', GOOGLE_WALLET: 'Google Wallet'}

#: Kinds whose money is on the app's cash account, and on its investment one.
CASH_KINDS = ('card', 'refund', 'transfer_out', 'transfer_in', 'saveback')
INVEST_KINDS = ('savings_plan', 'dividend', 'saveback')


def _utc(posted: str) -> datetime:
    return datetime.strptime(posted[:19], '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc)


def local_date(posted: str) -> str:
    """The day the payment happened, where the server is (posted_at is UTC)."""
    return _utc(posted).astimezone().date().isoformat()


def _plain(text: Optional[str]) -> str:
    """"LVMH Moët Hennessy" and "LVMH MOET HENNESSY " compare equal."""
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(c for c in text if not unicodedata.combining(c)).lower()
    return ' '.join(''.join(c if c.isalnum() else ' ' for c in text).split())


# ── pairings learnt in review ───────────────────────────────────────────────

def link(db, what: str, key: str) -> Optional[Dict[str, Any]]:
    with db.db_connection(commit=False) as conn:
        row = conn.execute("SELECT * FROM phone_links WHERE what = ? AND key = ?",
                           (what, key)).fetchone()
    return dict(row) if row else None


def remember(db, what: str, key: str, account_id: Optional[int] = None,
             debt_id: Optional[int] = None) -> None:
    with db.db_connection(commit=True) as conn:
        conn.execute("""
            INSERT INTO phone_links (what, key, account_id, debt_id) VALUES (?, ?, ?, ?)
            ON CONFLICT (what, key) DO UPDATE SET account_id = excluded.account_id,
                                                  debt_id = excluded.debt_id
        """, (what, key, account_id, debt_id))


def forget_person(db, key: str) -> None:
    """A person's transfers changed meaning (a loan, then an account)."""
    with db.db_connection(commit=True) as conn:
        conn.execute("DELETE FROM phone_links WHERE key = ? AND what IN "
                     "('transfer_to', 'loan_to')", (key,))


def app_key(username: str, package: str) -> str:
    return f"{username}|{package}"


# ── reading new notifications ───────────────────────────────────────────────

def process_new(db) -> int:
    """Proposals for the notifications that have none yet. Returns how many."""
    with db.db_connection(commit=False) as conn:
        pending = [dict(r) for r in conn.execute("""
            SELECT n.* FROM captured_notifications n
             WHERE NOT EXISTS (SELECT 1 FROM phone_proposals p WHERE p.notification_id = n.id)
             ORDER BY n.posted_at, n.id""")]
    for n in pending:
        found = read(n['package'], n.get('title'), n.get('big_text') or n.get('text'))
        kind = found['kind']
        status = 'dropped' if kind == 'confirm' else 'new'
        with db.db_connection(commit=True) as conn:
            cursor = conn.execute("""
                INSERT OR IGNORE INTO phone_proposals
                    (notification_id, username, package, kind, status, amount, original,
                     payee, card, last4, security, posted_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (n['id'], n['username'], n['package'], kind, status, found.get('amount'),
                  found.get('original'), found.get('payee'), found.get('card'),
                  found.get('last4'), found.get('security'), n['posted_at']))
            new_id = cursor.lastrowid
            if status != 'new' or _repeat(conn, new_id, n):
                continue
            echo = n['package'] == SAMSUNG_WALLET
            if (kind in ('card', 'wallet_card') or echo) and (found.get('amount') is not None
                                                              or found.get('original')):
                _merge(conn, new_id, n['username'], 'wallet_card' if echo else kind,
                       found.get('amount'), found.get('original'), n['posted_at'])
    return len(pending)


def _window(posted: str) -> tuple:
    at = _utc(posted)
    return at - timedelta(minutes=MERGE_MINUTES), at + timedelta(minutes=MERGE_MINUTES)


def _repeat(conn, proposal_id: int, n: Dict[str, Any]) -> bool:
    """An app updating a notification it already showed (2.68.2): the phone
    sends it again, same notification key and wording, with a new time. Merged
    into the first one, or into what that one was merged into."""
    key = n['phone_key'].rsplit('|', 1)[0] + '|'
    start, end = _window(n['posted_at'])
    rows = conn.execute("""
        SELECT p.id, p.merged_into, p.posted_at FROM phone_proposals p
          JOIN captured_notifications c ON c.id = p.notification_id
         WHERE c.username = ? AND c.package = ? AND p.id != ? AND p.status != 'dropped'
           AND substr(c.phone_key, 1, ?) = ?
           AND COALESCE(c.title, '') = ? AND COALESCE(c.big_text, c.text, '') = ?
         ORDER BY p.id
    """, (n['username'], n['package'], proposal_id, len(key), key,
          n.get('title') or '', n.get('big_text') or n.get('text') or '')).fetchall()
    for row in rows:
        if start <= _utc(row['posted_at']) <= end:
            conn.execute("UPDATE phone_proposals SET status = 'merged', merged_into = ? WHERE id = ?",
                         (row['merged_into'] or row['id'], proposal_id))
            return True
    return False


def _merge(conn, proposal_id: int, username: str, kind: str, amount: Optional[float],
           original: Optional[str], posted: str) -> None:
    """The same payment from two apps: Trade Republic's is kept (its shop name
    is the short one, and abroad only it gives euros), Google Wallet's merged
    into it. Abroad Google Wallet gives no euros: the amount paid ("NOK
    255.00") is compared instead (2.68.2). The kept one takes Google Wallet's
    card, so the card's pairing chooses the account."""
    start, end = _window(posted)
    # Samsung Wallet's echo of the payment (2.75.2) merges like Google Wallet's.
    other = "kind = 'card'" if kind != 'card' else \
        f"(kind = 'wallet_card' OR (kind = 'unknown' AND package = '{SAMSUNG_WALLET}'))"
    rows = conn.execute(f"""
        SELECT id, posted_at FROM phone_proposals
         WHERE username = ? AND {other} AND id != ? AND merged_into IS NULL
           AND (ABS(amount - ?) < 0.005 OR original = ?)
           AND status IN ('new', 'added', 'already', 'skipped')
    """, (username, proposal_id, amount, original)).fetchall()
    for row in rows:
        if not (start <= _utc(row['posted_at']) <= end):
            continue
        keep, merge = (proposal_id, row['id']) if kind == 'card' else (row['id'], proposal_id)
        conn.execute("UPDATE phone_proposals SET status = 'merged', merged_into = ? WHERE id = ?",
                     (keep, merge))
        conn.execute("""UPDATE phone_proposals SET
                            card = COALESCE(card, (SELECT card FROM phone_proposals WHERE id = ?)),
                            last4 = COALESCE(last4, (SELECT last4 FROM phone_proposals WHERE id = ?))
                        WHERE id = ?""", (merge, merge, keep))
        if kind != 'card':   # a card payment may have both a Wallet and an echo
            return


# ── what the review shows ───────────────────────────────────────────────────

def _security(db, name: Optional[str]) -> Optional[Dict[str, Any]]:
    """The security a notification names, matched on its name."""
    wanted = _plain(name)
    if not wanted:
        return None
    with db.db_connection(commit=False) as conn:
        rows = [dict(r) for r in conn.execute("SELECT id, symbol, name FROM securities")]
    for row in rows:
        have = _plain(row['name'])
        if have and (have == wanted or have.startswith(wanted) or wanted.startswith(have)):
            return row
    return None


def _holding(db, security_id: int, prefer_account: Optional[int]) -> Optional[Dict[str, Any]]:
    with db.db_connection(commit=False) as conn:
        rows = [dict(r) for r in conn.execute("""
            SELECT h.id, h.account_id, h.quantity AS shares, h.current_price, a.name AS account_name
              FROM investment_holdings h JOIN accounts a ON a.id = h.account_id
             WHERE h.security_id = ?""", (security_id,))]
    rows.sort(key=lambda h: (h['account_id'] != prefer_account, -(h['shares'] or 0)))
    return rows[0] if rows else None


def _price(db, holding: Dict[str, Any]) -> Optional[float]:
    """The latest known price: its quote, else its latest buy."""
    if holding.get('current_price'):
        return float(holding['current_price'])
    with db.db_connection(commit=False) as conn:
        row = conn.execute("""SELECT price_per_share FROM investment_transactions
                               WHERE holding_id = ? AND transaction_type = 'buy'
                               ORDER BY transaction_date DESC, id DESC LIMIT 1""",
                           (holding['id'],)).fetchone()
    return float(row[0]) if row and row[0] else None


def _category(db, payee: Optional[str]) -> Optional[Dict[str, Any]]:
    """A rule for the shop, else the category its lines are usually filed under."""
    rule = db.match_category_rule(payee, None)
    if rule:
        return {'type_id': rule['type_id'], 'subtype_id': rule['subtype_id'],
                'name': f"{rule['type_name']} › {rule['subtype_name']}", 'source': 'rule'}
    history = db.get_category_suggestion_by_recipient(payee) if payee else []
    if history:
        top = history[0]
        return {'type_id': top['type_id'], 'subtype_id': top['subtype_id'],
                'name': f"{top['type_name']} › {top['subtype_name']}", 'source': 'history',
                'times': top.get('count')}
    return None


def _already(db, account_id: Optional[int], amount: Optional[float], day: str,
             direction: int) -> Optional[Dict[str, Any]]:
    """A line that looks like this one already: same account, same amount and
    direction, within DUPLICATE_DAYS."""
    if not account_id or amount is None:
        return None
    start = (datetime.fromisoformat(day) - timedelta(days=DUPLICATE_DAYS)).date().isoformat()
    end = (datetime.fromisoformat(day) + timedelta(days=DUPLICATE_DAYS)).date().isoformat()
    with db.db_connection(commit=False) as conn:
        row = conn.execute("""
            SELECT id, transaction_date, amount, destinataire, description FROM transactions
             WHERE account_id = ? AND ABS(amount - ?) < 0.005
               AND transaction_date BETWEEN ? AND ?
             ORDER BY ABS(julianday(transaction_date) - julianday(?)) LIMIT 1
        """, (account_id, direction * amount, start, end, day)).fetchone()
    return dict(row) if row else None


REFUND_DAYS = 120


def _refunded_expenses(db, p: Dict[str, Any], day: str) -> Dict[str, List[Dict[str, Any]]]:
    """The expenses a refund may pay back: those of a shop whose name starts
    like the sender's ("NORWEGIAN AI3282…" → "Norwegian"), earlier than the
    refund and with enough left to refund it. `exact` are those that were paid
    that amount (the note Add writes holds "NOK 790.00", else the euros)."""
    first = (_plain(p.get('payee')).split() or [''])[0]
    out: Dict[str, List[Dict[str, Any]]] = {'exact': [], 'near': []}
    if len(first) < 3:
        return out
    start = (datetime.fromisoformat(day) - timedelta(days=REFUND_DAYS)).date().isoformat()
    for name in db.get_refund_recipients():
        if (_plain(name).split() or [''])[0] != first:
            continue
        for e in db.get_refundable_expenses(name, 20):
            if not start <= e['transaction_date'] <= day:
                continue
            fits = p.get('amount') is None or e['remaining'] >= p['amount'] - 0.005
            same = (p.get('original') and p['original'] in (e.get('description') or '')) or \
                (not p.get('original') and abs(-e['amount'] - (p.get('amount') or 0)) < 0.005)
            if not fits:
                continue
            if same:
                out['exact'].append(e)
            out['near'].append(e)
    return out


def _saveback_fund(db, username: str) -> Optional[str]:
    """Saveback goes into a savings plan: the last plan's fund, if any."""
    with db.db_connection(commit=False) as conn:
        row = conn.execute("""SELECT security FROM phone_proposals
                               WHERE username = ? AND kind = 'savings_plan' AND security IS NOT NULL
                               ORDER BY posted_at DESC LIMIT 1""", (username,)).fetchone()
    return row[0] if row else None


def view(db, p: Dict[str, Any], notification: Dict[str, Any]) -> Dict[str, Any]:
    """A proposal as the review page shows it, with its suggestion."""
    day = local_date(p['posted_at'])
    key = app_key(p['username'], p['package'])
    cash = link(db, 'cash', key)
    invest = link(db, 'invest', key)
    suggestion: Dict[str, Any] = {}
    kind = p['kind']
    person = (p.get('payee') or '').strip().lower()

    if kind in ('card', 'wallet_card'):
        # The card ending typed on an account decides (2.69.0); else what
        # the reviews taught.
        ending = db.account_by_ending(p['last4']) if p.get('last4') else None
        card = link(db, 'card', p['last4']) if p.get('last4') else None
        suggestion['account_id'] = ending or (card or cash or {}).get('account_id')
        suggestion['category'] = _category(db, p.get('payee'))
    elif kind == 'refund':
        suggestion['account_id'] = (cash or {}).get('account_id')
        found = _refunded_expenses(db, p, day)
        # One expense matching what was paid is sure enough for Accept (2.76.0);
        # else the review shows the shop's recent expenses and Modify chooses.
        if len(found['exact']) == 1:
            suggestion['refund_of'] = found['exact'][0]
        suggestion['candidates'] = found['near'][:5]
    elif kind == 'transfer_out':
        suggestion['account_id'] = (cash or {}).get('account_id')
        loan = link(db, 'loan_to', person)
        to = link(db, 'transfer_to', person)
        if loan:
            suggestion['loan_id'] = loan['debt_id']
        elif to:
            suggestion['to_account_id'] = to['account_id']
    elif kind == 'transfer_in':
        suggestion['account_id'] = (cash or {}).get('account_id')
        came = link(db, 'transfer_from', person)
        if came:
            suggestion['from_account_id'] = came['account_id']
    if kind in INVEST_KINDS:
        name = p.get('security') or (_saveback_fund(db, p['username']) if kind == 'saveback' else None)
        security = _security(db, name)
        suggestion['security'] = security
        holding = _holding(db, security['id'], (invest or {}).get('account_id')) if security else None
        suggestion['holding_id'] = holding['id'] if holding else None
        suggestion['invest_account_id'] = (holding or invest or {}).get('account_id')
        if holding:
            suggestion['shares_held'] = holding['shares']
        if kind in ('savings_plan', 'saveback') and holding and p.get('amount'):
            price = _price(db, holding)
            if price:
                suggestion['price'] = round(price, 4)
                suggestion['shares'] = round(p['amount'] / price, 6)
    if kind == 'saveback':
        suggestion['account_id'] = (cash or {}).get('account_id')

    direction = {'card': -1, 'wallet_card': -1, 'transfer_out': -1, 'transfer_in': 1, 'refund': 1}.get(kind)
    duplicate = (_already(db, suggestion.get('account_id'), p.get('amount'), day, direction)
                 if direction and p['status'] == 'new' else None)

    with db.db_connection(commit=False) as conn:
        merged = [dict(r) for r in conn.execute("""
            SELECT p.id, p.package, p.payee, p.card, n.title, COALESCE(n.big_text, n.text) AS text
              FROM phone_proposals p JOIN captured_notifications n ON n.id = p.notification_id
             WHERE p.merged_into = ?""", (p['id'],))]
    for m in merged:
        m['app'] = APP_NAMES.get(m['package'], m['package'])

    return {
        'id': p['id'],
        'kind': kind,
        'status': p['status'],
        'app': APP_NAMES.get(p['package'], p['package']),
        'username': p['username'],
        'posted_at': p['posted_at'],
        'date': day,
        'amount': p.get('amount'),
        'original': p.get('original'),
        'payee': p.get('payee'),
        'card': p.get('card'),
        'security_name': p.get('security'),
        'title': notification.get('title'),
        'text': notification.get('big_text') or notification.get('text'),
        'merged_into': p.get('merged_into'),
        'merged': merged,
        'result': p.get('result'),
        'decided_by': p.get('decided_by'),
        'decided_at': p.get('decided_at'),
        'suggestion': suggestion,
        'possible_duplicate': duplicate,
    }


def proposals(db, status: Optional[str] = None) -> List[Dict[str, Any]]:
    """Proposals, newest first: those waiting (status 'new'), or one status."""
    query = """SELECT p.*, n.title, n.text, n.big_text FROM phone_proposals p
                 JOIN captured_notifications n ON n.id = p.notification_id"""
    params: List[Any] = []
    if status:
        query += " WHERE p.status = ?"
        params.append(status)
    query += " ORDER BY p.posted_at DESC, p.id DESC"
    with db.db_connection(commit=False) as conn:
        rows = [dict(r) for r in conn.execute(query, params)]
    return [view(db, row, row) for row in rows]


def counts(db) -> Dict[str, int]:
    with db.db_connection(commit=False) as conn:
        return {row[0]: row[1] for row in conn.execute(
            "SELECT status, COUNT(*) FROM phone_proposals GROUP BY status")}


def decide(db, proposal_id: int, status: str, username: str, result: Optional[str] = None) -> None:
    with db.db_connection(commit=True) as conn:
        conn.execute("""UPDATE phone_proposals SET status = ?, result = ?, decided_by = ?,
                               decided_at = CURRENT_TIMESTAMP WHERE id = ?""",
                     (status, result, username, proposal_id))
