"""
Envelopes API endpoints
Manage savings goals (envelopes)
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional
import sys, os
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
from api.auth import get_current_user, User
import logging
import savings_goals

logger = logging.getLogger(__name__)

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py

class EnvelopeCreate(BaseModel):
    name: str
    #: 0: no target, the goal keeps going at its monthly amount (2.45.0).
    target_amount: float = 0.0
    #: What is already saved: becomes the goal's first entry, "Starting amount".
    current_amount: float = 0.0
    deadline: Optional[str] = None
    description: Optional[str] = None
    color: str = '#4ECDC4'
    tags: Optional[str] = None
    is_active: bool = True
    # 2.42.0
    owner_id: Optional[int] = None
    currency: Optional[str] = None
    monthly_amount: Optional[float] = None
    auto_put_aside: bool = False
    reminder: bool = False
    day: int = 1
    account_id: Optional[int] = None
    # 2.45.0: 'save' or 'invest' (a monthly investment on account_id), and
    # the yearly growth (%) the projection assumes.
    kind: str = 'save'
    expected_return: Optional[float] = None


class EnvelopeUpdate(BaseModel):
    name: Optional[str] = None
    target_amount: Optional[float] = None
    deadline: Optional[str] = None
    description: Optional[str] = None
    color: Optional[str] = None
    tags: Optional[str] = None
    is_active: Optional[bool] = None
    owner_id: Optional[int] = None
    currency: Optional[str] = None
    monthly_amount: Optional[float] = None
    auto_put_aside: Optional[bool] = None
    reminder: Optional[bool] = None
    day: Optional[int] = None
    account_id: Optional[int] = None
    kind: Optional[str] = None
    expected_return: Optional[float] = None


class EnvelopeTransaction(BaseModel):
    envelope_id: int
    amount: float
    description: str = ''
    date: Optional[str] = None
    account_id: Optional[int] = None
    transaction_id: Optional[int] = None
    #: 'spent' for a purchase paid from the goal (the add window's "Paid from
    #: goal"); otherwise money put aside or taken out by hand.
    kind: Optional[str] = None


class Move(BaseModel):
    amount: float
    from_account_id: Optional[int] = None
    to_account_id: Optional[int] = None
    date: Optional[str] = None
    description: str = ''


class EntryUpdate(BaseModel):
    amount: Optional[float] = None
    date: Optional[str] = None
    account_id: Optional[int] = None
    description: Optional[str] = None


def _bool(value):
    return None if value is None else (1 if value else 0)


@router.get("/")
def get_envelopes(
    include_inactive: bool = False,
    current_user: User = Depends(get_current_user)
):
    """Every goal, with its plan (savings_goals.plan): what this month asks."""
    try:
        # A monthly put-aside due today is in before the plans are worked out.
        savings_goals.check(db)
    except Exception as e:
        logger.warning("Savings goal check failed: %s", e)
    envelopes = db.get_envelopes(include_inactive=include_inactive)
    return {"envelopes": savings_goals.with_plans(db, envelopes)}


@router.get("/projection")
def get_projection(years: int = 20, current_user: User = Depends(get_current_user)):
    """What the goals that keep going could be worth year by year
    (savings_goals.projection)."""
    if not 1 <= years <= 40:
        raise HTTPException(status_code=400, detail="Choose between 1 and 40 years")
    return savings_goals.projection(db, years)


@router.post("/")
def create_envelope(envelope: EnvelopeCreate, current_user: User = Depends(get_current_user)):
    """Create a savings goal."""
    data = envelope.model_dump()
    for key in ('is_active', 'auto_put_aside', 'reminder'):
        data[key] = _bool(data[key])
    try:
        envelope_id = db.add_envelope(data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"message": "Savings goal created", "envelope_id": envelope_id}


@router.put("/{envelope_id}/reactivate")
def reactivate_envelope(envelope_id: int, current_user: User = Depends(get_current_user)):
    """Reactivate a deactivated envelope"""
    success = db.update_envelope(envelope_id, {'is_active': 1})
    if not success:
        raise HTTPException(status_code=400, detail="Failed to reactivate envelope")
    return {"message": "Envelope reactivated"}


@router.put("/{envelope_id}")
def update_envelope(envelope_id: int, envelope: EnvelopeUpdate, current_user: User = Depends(get_current_user)):
    """Change a goal's settings (the saved amount follows its entries)."""
    data = envelope.model_dump(exclude_unset=True)
    for key in ('is_active', 'auto_put_aside', 'reminder'):
        if key in data:
            data[key] = _bool(data[key])
    try:
        success = db.update_envelope(envelope_id, data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not success:
        raise HTTPException(status_code=400, detail="Failed to update envelope")
    return {"message": "Envelope updated"}

@router.delete("/{envelope_id}")
def delete_envelope(
    envelope_id: int,
    permanent: bool = False,
    current_user: User = Depends(get_current_user)
):
    """
    Delete envelope.
    - If permanent=False (default): Soft delete (deactivate)
    - If permanent=True: Permanently delete envelope and all transactions
    """
    if permanent:
        success = db.permanent_delete_envelope(envelope_id)
        message = "Envelope permanently deleted"
    else:
        success = db.delete_envelope(envelope_id)
        message = "Envelope deactivated"

    if not success:
        raise HTTPException(status_code=400, detail="Failed to delete envelope")
    return {"message": message}

@router.post("/transactions")
def add_envelope_transaction(transaction: EnvelopeTransaction, current_user: User = Depends(get_current_user)):
    """Money put aside for a goal or taken out, optionally linked to a line."""
    envelope = db.get_envelope(transaction.envelope_id)
    if not envelope:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    warnings = []
    if transaction.amount > 0:
        new_total = (envelope.get('current_amount', 0) or 0) + transaction.amount
        target = envelope.get('target_amount', 0) or 0
        if target > 0 and new_total > target:
            warnings.append(f"This goes {new_total - target:.2f} beyond the goal")

        # Goals earmark money that stays on the account, so nothing stops you
        # reserving more than the account holds — and then several goals each
        # promise the same euro. Reserving ahead of money arriving is legitimate,
        # so this warns rather than refuses.
        over_allocation = db.check_envelope_allocation(
            transaction.account_id, transaction.amount, transaction.envelope_id)
        if over_allocation:
            warnings.append(over_allocation)

    from datetime import datetime
    kind = getattr(transaction, 'kind', None)
    kind = kind if kind in ('manual', 'spent') else 'manual'
    try:
        trans_id = db.add_envelope_transaction({
            'envelope_id': transaction.envelope_id,
            'transaction_date': transaction.date or datetime.now().strftime('%Y-%m-%d'),
            'amount': transaction.amount,
            'account_id': transaction.account_id,
            'description': transaction.description,
            'transaction_id': transaction.transaction_id,
            'kind': kind,
        })
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    result = {"message": "Transaction added", "transaction_id": trans_id}
    if warnings:
        result["warnings"] = warnings
        result["warning"] = " ".join(warnings)   # kept for existing callers
    return result


@router.post("/{envelope_id}/move")
def move_goal_money(envelope_id: int, move: Move, current_user: User = Depends(get_current_user)):
    """Move some of a goal's money to another account: its total stays."""
    try:
        db.move_goal_money(envelope_id, move.amount, move.from_account_id, move.to_account_id,
                           move.date, move.description)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    # Said when the account now holds less than its goals count on.
    target = next((a for a in db.get_envelope_allocations_by_account()
                   if a['account_id'] == move.to_account_id), None)
    warning = (f"{target['name']} now holds less than its goals count on "
               f"({target['available']:,.2f} {target['currency']} free)"
               if target and target['over_allocated'] else None)
    return {"message": "Moved", **({"warning": warning} if warning else {})}


@router.put("/transactions/{entry_id}")
def update_envelope_transaction(entry_id: int, entry: EntryUpdate,
                                current_user: User = Depends(get_current_user)):
    """Correct an entry of a goal."""
    data = entry.model_dump(exclude_unset=True)
    if 'date' in data:
        data['transaction_date'] = data.pop('date')
    try:
        if not db.update_envelope_transaction(entry_id, data):
            raise HTTPException(status_code=404, detail="Entry not found")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"message": "Entry updated"}


@router.delete("/transactions/{entry_id}")
def delete_envelope_transaction(entry_id: int, current_user: User = Depends(get_current_user)):
    """Remove an entry of a goal."""
    if not db.delete_envelope_transaction(entry_id):
        raise HTTPException(status_code=404, detail="Entry not found")
    return {"message": "Entry deleted"}


@router.get("/{envelope_id}/transactions")
def get_envelope_transactions(envelope_id: int, current_user: User = Depends(get_current_user)):
    """Get transactions for specific envelope with linked transaction details"""
    transactions = db.get_envelope_transactions(envelope_id)

    # Map transaction_date to date for frontend consistency and include linked transaction details
    mapped_transactions = []
    for trans in transactions:
        # A move is one line: its half going in (its note says from where).
        if trans.get('kind') == 'move' and (trans.get('amount') or 0) < 0:
            continue
        mapped_trans = {
            'id': trans.get('id'),
            'envelope_id': trans.get('envelope_id'),
            'amount': trans.get('amount'),
            'date': trans.get('transaction_date'),  # Map transaction_date to date
            'description': trans.get('description'),
            'account_id': trans.get('account_id'),
            'account_name': trans.get('account_name'),
            'created_at': trans.get('created_at'),
            'transaction_id': trans.get('transaction_id'),
            'kind': trans.get('kind') or 'manual',
            'linked_transaction': {
                'date': trans.get('linked_transaction_date'),
                'description': trans.get('linked_transaction_description'),
                'amount': trans.get('linked_transaction_amount')
            } if trans.get('transaction_id') else None
        }
        mapped_transactions.append(mapped_trans)

    return {"transactions": mapped_transactions}


@router.get("/allocations/by-account")
def get_allocations_by_account(current_user: User = Depends(get_current_user)):
    """Per account: what it holds, what envelopes have reserved, what is free."""
    return {"accounts": db.get_envelope_allocations_by_account()}


@router.get("/allocations/detail")
def get_allocations_detail(account_id: Optional[int] = None,
                           current_user: User = Depends(get_current_user)):
    """Which envelope has reserved what, and on which account."""
    return {"allocations": db.get_envelope_allocations_detail(account_id)}
