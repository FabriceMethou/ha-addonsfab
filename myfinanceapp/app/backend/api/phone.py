"""
Payments read from the phone, for review (2.44.0). See phone_payments.py.

Nothing is added until someone approves it: "Add" writes the proposed line
through the same routes as the add window (an expense, a transfer, a loan
payment, an investment trade), so every rule they apply holds here too. What
the review chose (a card's account, where a person's transfers go) is
remembered for the next ones.
"""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

import os
import sys
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

import phone_payments as pp
from api import debts as debts_api
from api import investments as investments_api
from api import transactions as transactions_api
from api.auth import get_current_user, User
from deps import lazy_db

router = APIRouter()
db = lazy_db


class Approval(BaseModel):
    #: The account the money left or arrived on (cash side).
    account_id: Optional[int] = None
    #: A card payment's category.
    type_id: Optional[int] = None
    subtype_id: Optional[int] = None
    #: A refund: the expense it pays back.
    refund_of_id: Optional[int] = None
    #: A transfer sent: to one of your accounts, or a loan payment.
    to_account_id: Optional[int] = None
    loan_id: Optional[int] = None
    #: A transfer received: from one of your accounts.
    from_account_id: Optional[int] = None
    #: Investments: the holding, and for a buy the shares (the price follows).
    holding_id: Optional[int] = None
    shares: Optional[float] = None
    #: Saveback: the income's category (Other Income › Saveback by default).
    income_subtype_id: Optional[int] = None


def _user(current_user) -> str:
    return getattr(current_user, 'username', '') or ''


def _proposal(proposal_id: int):
    with db.db_connection(commit=False) as conn:
        row = conn.execute("SELECT * FROM phone_proposals WHERE id = ?", (proposal_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Proposal not found")
    return dict(row)


def _transfer() -> tuple:
    """The Transfer category and its first subcategory."""
    with db.db_connection(commit=False) as conn:
        row = conn.execute("""SELECT tt.id, MIN(ts.id) FROM transaction_types tt
                                JOIN transaction_subtypes ts ON ts.type_id = tt.id
                               WHERE tt.name = 'Transfer' AND tt.category = 'transfer'""").fetchone()
    if not row or not row[0]:
        raise HTTPException(status_code=400, detail="No Transfer category: add one on the Categories page")
    return row[0], row[1]


def _saveback_subtype() -> int:
    """Other Income › Saveback, made the first time."""
    with db.db_connection(commit=True) as conn:
        row = conn.execute("""SELECT ts.id FROM transaction_subtypes ts
                                JOIN transaction_types tt ON tt.id = ts.type_id
                               WHERE tt.category = 'income' AND ts.name = 'Saveback'""").fetchone()
        if row:
            return row[0]
        income = conn.execute("SELECT id FROM transaction_types WHERE name = 'Other Income' "
                              "AND category = 'income'").fetchone()
        if not income:
            raise HTTPException(status_code=400, detail="Choose the income category for Saveback")
        return conn.execute("INSERT INTO transaction_subtypes (type_id, name) VALUES (?, 'Saveback')",
                            (income[0],)).lastrowid


@router.get("/proposals")
def list_proposals(status: Optional[str] = None, current_user: User = Depends(get_current_user)):
    """What the phone's notifications propose. New ones are read first."""
    pp.process_new(db)
    return {"proposals": pp.proposals(db, status), "counts": pp.counts(db)}


@router.get("/proposals/count")
def count_waiting(current_user: User = Depends(get_current_user)):
    """How many wait for review (the menu's counter)."""
    pp.process_new(db)
    return {"waiting": pp.counts(db).get('new', 0)}


@router.post("/proposals/{proposal_id}/add")
def add(proposal_id: int, body: Approval, current_user: User = Depends(get_current_user)):
    """Add the proposed line, as approved."""
    p = _proposal(proposal_id)
    if p['status'] != 'new':
        raise HTTPException(status_code=400, detail="This one was already reviewed")
    amount = p.get('amount')
    if not amount:
        raise HTTPException(status_code=400, detail="No amount was read: use Change")
    day = pp.local_date(p['posted_at'])
    key = pp.app_key(p['username'], p['package'])
    person = (p.get('payee') or '').strip().lower()
    kind = p['kind']
    try:
        if kind in ('card', 'wallet_card'):
            if not body.account_id or not body.subtype_id or not body.type_id:
                raise HTTPException(status_code=400, detail="Choose the account and the category")
            note = f"{p['original']} — read from {pp.APP_NAMES.get(p['package'], 'the phone')}" \
                if p.get('original') else None
            created = transactions_api.create_transaction(transactions_api.TransactionCreate(
                account_id=body.account_id, date=day, amount=amount, type_id=body.type_id,
                subtype_id=body.subtype_id, destinataire=p.get('payee'), description=note),
                current_user)
            result = f"transaction {created['transaction_id']}"
            if p.get('last4'):
                pp.remember(db, 'card', p['last4'], body.account_id)
            else:
                pp.remember(db, 'cash', key, body.account_id)
        elif kind == 'refund':
            if not body.account_id or not body.refund_of_id:
                raise HTTPException(status_code=400, detail="Choose the account and the expense it pays back")
            note = f"{p['original']} — read from {pp.APP_NAMES.get(p['package'], 'the phone')}" \
                if p.get('original') else None
            created = transactions_api.create_refund(body.refund_of_id, transactions_api.RefundCreate(
                account_id=body.account_id, date=day, amount=amount, description=note), current_user)
            result = f"transaction {created['transaction_id']}"
            pp.remember(db, 'cash', key, body.account_id)
        elif kind == 'transfer_out':
            if not body.account_id:
                raise HTTPException(status_code=400, detail="Choose the account the money left")
            if body.loan_id:
                paid = debts_api.add_debt_payment(debts_api.DebtPayment(
                    debt_id=body.loan_id, amount=amount, payment_date=day,
                    payment_type='monthly', account_id=body.account_id,
                    notes=f"Sent to {p.get('payee')}"), current_user)
                result = f"loan payment {paid.get('payment_id', '')}".strip()
                pp.forget_person(db, person)
                pp.remember(db, 'loan_to', person, debt_id=body.loan_id)
            elif body.to_account_id:
                created = transactions_api.create_transaction(transactions_api.TransactionCreate(
                    account_id=body.account_id, date=day, amount=amount,
                    type_id=_transfer()[0], subtype_id=_transfer()[1],
                    transfer_account_id=body.to_account_id,
                    description=f"To {p.get('payee')}"), current_user)
                result = f"transaction {created['transaction_id']}"
                pp.forget_person(db, person)
                pp.remember(db, 'transfer_to', person, account_id=body.to_account_id)
            else:
                raise HTTPException(status_code=400, detail="Choose where the money went")
            pp.remember(db, 'cash', key, body.account_id)
        elif kind == 'transfer_in':
            if not body.account_id or not body.from_account_id:
                raise HTTPException(status_code=400, detail="Choose where the money came from")
            created = transactions_api.create_transaction(transactions_api.TransactionCreate(
                account_id=body.from_account_id, date=day, amount=amount,
                type_id=_transfer()[0], subtype_id=_transfer()[1],
                transfer_account_id=body.account_id,
                description=f"From {p.get('payee')}"), current_user)
            result = f"transaction {created['transaction_id']}"
            pp.remember(db, 'cash', key, body.account_id)
            pp.remember(db, 'transfer_from', person, account_id=body.from_account_id)
        elif kind in ('savings_plan', 'saveback', 'dividend'):
            if not body.holding_id:
                raise HTTPException(status_code=400, detail="Choose the investment")
            parts = []
            if kind == 'saveback':
                if not body.account_id:
                    raise HTTPException(status_code=400, detail="Choose the account Saveback arrives on")
                subtype = body.income_subtype_id or _saveback_subtype()
                with db.db_connection(commit=False) as conn:
                    income_type = conn.execute("SELECT type_id FROM transaction_subtypes WHERE id = ?",
                                               (subtype,)).fetchone()[0]
                income = transactions_api.create_transaction(transactions_api.TransactionCreate(
                    account_id=body.account_id, date=day, amount=amount, type_id=income_type,
                    subtype_id=subtype, destinataire='Trade Republic', description='Saveback'),
                    current_user)
                parts.append(f"transaction {income['transaction_id']}")
                pp.remember(db, 'cash', key, body.account_id)
            if kind == 'dividend':
                trade = investments_api.create_transaction(investments_api.InvestmentTransactionCreate(
                    holding_id=body.holding_id, transaction_type='dividend',
                    quantity=body.shares or 0, price=amount, transaction_date=day,
                    notes='Read from Trade Republic'), current_user)
            else:
                if not body.shares or body.shares <= 0:
                    raise HTTPException(status_code=400, detail="Enter the number of shares bought")
                trade = investments_api.create_transaction(investments_api.InvestmentTransactionCreate(
                    holding_id=body.holding_id, transaction_type='buy', quantity=body.shares,
                    price=round(amount / body.shares, 6), transaction_date=day,
                    notes='Saveback' if kind == 'saveback' else 'Savings plan'), current_user)
            parts.append(f"trade {trade['transaction_id']}")
            result = ", ".join(parts)
            with db.db_connection(commit=False) as conn:
                invest_account = conn.execute("SELECT account_id FROM investment_holdings WHERE id = ?",
                                              (body.holding_id,)).fetchone()
            if invest_account:
                pp.remember(db, 'invest', key, invest_account[0])
        else:
            raise HTTPException(status_code=400, detail="Not understood: use Change, or Skip")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    pp.decide(db, proposal_id, 'added', _user(current_user), result)
    return {"message": "Added", "result": result}


class Done(BaseModel):
    #: What the add window saved, to learn from it (2.44.1).
    transaction_id: Optional[int] = None
    payment_id: Optional[int] = None


@router.post("/proposals/{proposal_id}/accept")
def accept(proposal_id: int, current_user: User = Depends(get_current_user)):
    """Add the line exactly as suggested: the phone app's Accept (2.67.0). The
    phone key may approve what the server proposes, never send its own
    choices; a proposal missing a choice is finished on the website."""
    p = _proposal(proposal_id)
    if p['status'] != 'new':
        raise HTTPException(status_code=400, detail="This one was already reviewed")
    s = pp.view(db, p, {})['suggestion']
    kind = p['kind']
    category = s.get('category') or {}
    body = Approval(account_id=s.get('account_id'))
    if kind in ('card', 'wallet_card'):
        body.type_id, body.subtype_id = category.get('type_id'), category.get('subtype_id')
    elif kind == 'refund':
        body.refund_of_id = (s.get('refund_of') or {}).get('id')
        if not body.refund_of_id:
            raise HTTPException(status_code=400, detail="Something is missing: finish it on the website")
    elif kind == 'transfer_out':
        body.loan_id, body.to_account_id = s.get('loan_id'), None if s.get('loan_id') else s.get('to_account_id')
    elif kind == 'transfer_in':
        body.from_account_id = s.get('from_account_id')
    if kind in pp.INVEST_KINDS:
        body.holding_id = s.get('holding_id')
        body.shares = (s.get('shares_held') or 0) if kind == 'dividend' else s.get('shares')
        if not body.holding_id or (kind != 'dividend' and not body.shares):
            raise HTTPException(status_code=400, detail="Something is missing: finish it on the website")
    if not body.account_id and kind != 'dividend':
        raise HTTPException(status_code=400, detail="Something is missing: finish it on the website")
    if kind == 'unknown':
        raise HTTPException(status_code=400, detail="The app does not know this wording: finish it on the website")
    return add(proposal_id, body, current_user)


@router.post("/proposals/{proposal_id}/done")
def added_by_hand(proposal_id: int, body: Optional[Done] = None,
                  current_user: User = Depends(get_current_user)):
    """Added through the add window ("Modify"): marked as done, and what was
    chosen there is remembered like an Add's."""
    p = _proposal(proposal_id)
    if p['status'] != 'new':
        raise HTTPException(status_code=400, detail="This one was already reviewed")
    body = body or Done()
    key = pp.app_key(p['username'], p['package'])
    person = (p.get('payee') or '').strip().lower()
    result = 'added in the add window'
    with db.db_connection(commit=False) as conn:
        row = None
        if body.transaction_id:
            row = conn.execute("SELECT * FROM transactions WHERE id = ?", (body.transaction_id,)).fetchone()
            result = f"transaction {body.transaction_id}"
        payment = None
        if body.payment_id:
            payment = conn.execute("""SELECT dp.debt_id, t.account_id FROM debt_payments dp
                                        LEFT JOIN transactions t
                                               ON t.id = COALESCE(dp.principal_transaction_id, dp.transaction_id)
                                       WHERE dp.id = ?""", (body.payment_id,)).fetchone()
            result = f"loan payment {body.payment_id}"
    if payment and p['kind'] == 'transfer_out':
        pp.forget_person(db, person)
        pp.remember(db, 'loan_to', person, debt_id=payment['debt_id'])
        if payment['account_id']:
            pp.remember(db, 'cash', key, payment['account_id'])
    elif row:
        row = dict(row)
        if p['kind'] == 'refund':
            pp.remember(db, 'cash', key, row['account_id'])
        elif p['kind'] in ('card', 'wallet_card'):
            if p.get('last4'):
                pp.remember(db, 'card', p['last4'], row['account_id'])
            else:
                pp.remember(db, 'cash', key, row['account_id'])
        elif p['kind'] == 'transfer_out' and row.get('transfer_account_id'):
            pp.remember(db, 'cash', key, row['account_id'])
            pp.forget_person(db, person)
            pp.remember(db, 'transfer_to', person, account_id=row['transfer_account_id'])
        elif p['kind'] == 'transfer_in' and row.get('transfer_account_id'):
            # Entered from the account it came from, to this one.
            pp.remember(db, 'cash', key, row['transfer_account_id'])
            pp.remember(db, 'transfer_from', person, account_id=row['account_id'])
    pp.decide(db, proposal_id, 'added', _user(current_user), result)
    return {"message": "Done"}


@router.post("/proposals/{proposal_id}/skip")
def skip(proposal_id: int, current_user: User = Depends(get_current_user)):
    """Not a line to add: kept in the history, nothing added."""
    if _proposal(proposal_id)['status'] != 'new':
        raise HTTPException(status_code=400, detail="This one was already reviewed")
    pp.decide(db, proposal_id, 'skipped', _user(current_user))
    return {"message": "Skipped"}


@router.post("/proposals/{proposal_id}/already")
def already_entered(proposal_id: int, current_user: User = Depends(get_current_user)):
    """The line exists already (entered by hand, or from a bank statement)."""
    if _proposal(proposal_id)['status'] != 'new':
        raise HTTPException(status_code=400, detail="This one was already reviewed")
    pp.decide(db, proposal_id, 'already', _user(current_user))
    return {"message": "Marked as already entered"}


@router.post("/proposals/{proposal_id}/reopen")
def reopen(proposal_id: int, current_user: User = Depends(get_current_user)):
    """Back to review: a skipped, already-entered or dropped one. An added one
    is not: its line exists; delete it on the Transactions page first."""
    p = _proposal(proposal_id)
    if p['status'] not in ('skipped', 'already', 'dropped', 'merged'):
        raise HTTPException(status_code=400, detail="Only a skipped, dropped or merged one can come back")
    with db.db_connection(commit=True) as conn:
        conn.execute("""UPDATE phone_proposals SET status = 'new', merged_into = NULL, result = NULL,
                               decided_by = NULL, decided_at = NULL WHERE id = ?""", (proposal_id,))
    return {"message": "Back to review"}


@router.get("/links")
def links(current_user: User = Depends(get_current_user)):
    """What the review has learnt: cards, people, apps → accounts or loans."""
    with db.db_connection(commit=False) as conn:
        rows = [dict(r) for r in conn.execute("""
            SELECT l.*, a.name AS account_name, d.name AS loan_name FROM phone_links l
              LEFT JOIN accounts a ON a.id = l.account_id
              LEFT JOIN debts d ON d.id = l.debt_id ORDER BY l.what, l.key""")]
    return {"links": rows}


@router.delete("/links/{link_id}")
def forget(link_id: int, current_user: User = Depends(get_current_user)):
    with db.db_connection(commit=True) as conn:
        gone = conn.execute("DELETE FROM phone_links WHERE id = ?", (link_id,)).rowcount
    if not gone:
        raise HTTPException(status_code=404, detail="Not found")
    return {"message": "Forgotten"}
