"""
Transactions API endpoints
Manage financial transactions
"""
from fastapi import APIRouter, Depends, HTTPException, status, Query
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime, date
import sys
import os
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
from database import FLOW_CLAUSES
from utils import income_and_expense
from api.auth import get_current_user, User
from categorizer import TransactionCategorizer

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py
# Same root as everything else, so the trained model follows DATA_DIR.
import paths
CATEGORIZER_MODEL_PATH = str(paths.MODEL_PATH)
categorizer = TransactionCategorizer(model_path=CATEGORIZER_MODEL_PATH)

import threading
# Prevents concurrent requests from training the categorizer simultaneously,
# which would cause partial model file writes and potential corruption.
_categorizer_train_lock = threading.Lock()

# Alert deduplication: track sent alerts to avoid sending the same alert multiple times per day
_alert_lock = threading.Lock()
_sent_alerts: set = set()

def _is_alert_sent_today(alert: dict) -> bool:
    """Check if an alert of this type was already sent today."""
    from datetime import date as date_cls
    today = date_cls.today().isoformat()
    alert_key = (alert['type'], alert.get('category', 'daily'), today)
    with _alert_lock:
        return alert_key in _sent_alerts

def _mark_alert_sent(alert: dict):
    """Mark an alert as sent for today."""
    from datetime import date as date_cls
    today = date_cls.today().isoformat()
    alert_key = (alert['type'], alert.get('category', 'daily'), today)
    with _alert_lock:
        _sent_alerts.add(alert_key)
        # Clean up old entries (keep only today's)
        _sent_alerts.difference_update({k for k in _sent_alerts if k[2] != today})

# Pydantic models
class TransactionCreate(BaseModel):
    account_id: int
    date: str  # ISO format date string
    due_date: Optional[str] = None  # ISO format date string
    amount: float
    type_id: int
    subtype_id: Optional[int] = None
    description: Optional[str] = None
    destinataire: Optional[str] = None  # Recipient/payee
    transfer_account_id: Optional[int] = None
    transfer_amount: Optional[float] = None
    is_pending: bool = False
    tags: Optional[str] = None
    owner_id: Optional[int] = None  # Override owner; None = inherit from account
    # The expense this pays back (a refund or reimbursement): it then takes that
    # expense's category, with a positive amount. See database.add_refund.
    refund_of_id: Optional[int] = None


class RefundCreate(BaseModel):
    account_id: int
    date: str
    amount: float
    destinataire: Optional[str] = None  # defaults to the expense's recipient
    description: Optional[str] = None
    tags: Optional[str] = None
    owner_id: Optional[int] = None

class TransactionUpdate(BaseModel):
    account_id: Optional[int] = None
    date: Optional[str] = None
    due_date: Optional[str] = None  # ISO format date string
    amount: Optional[float] = None
    type_id: Optional[int] = None
    subtype_id: Optional[int] = None
    description: Optional[str] = None
    destinataire: Optional[str] = None  # Recipient/payee
    transfer_account_id: Optional[int] = None
    transfer_amount: Optional[float] = None
    is_pending: Optional[bool] = None
    tags: Optional[str] = None
    owner_id: Optional[int] = None  # Override owner; None = inherit from account

class TransactionFilter(BaseModel):
    account_id: Optional[int] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    type_id: Optional[int] = None
    subtype_id: Optional[int] = None
    min_amount: Optional[float] = None
    max_amount: Optional[float] = None
    search_text: Optional[str] = None
    tags: Optional[str] = None

class AutoCategorizeRequest(BaseModel):
    recipient: Optional[str] = None   # destinataire — primary signal
    description: Optional[str] = None  # fallback text context (not used for lookup currently)


APP_OWNED_SUBTYPE = ("Only the app files lines under this subcategory: "
                     "record it as an Investment trade or a Loan payment")


def _signed_amount(category: str, amount: float, transfer_account_id) -> float:
    """The amount as stored: expenses negative, income positive, a transfer
    negative on the side it leaves. A transfer-kind category used without a
    second account (Work expenses, Money borrowed) counts as neither income nor
    spending, and keeps the direction it was given: in positive, out negative."""
    if category == 'expense':
        return -abs(amount)
    if category == 'income':
        return abs(amount)
    if category == 'transfer' and transfer_account_id:
        return -abs(amount)
    return amount


def _check_flow(flow: str) -> str:
    """The flow filter, refused unless it names one of the dashboard cards."""
    if flow not in FLOW_CLAUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown flow '{flow}'. Expected one of: {', '.join(FLOW_CLAUSES)}")
    return flow

@router.get("/")
def get_transactions(
    account_id: Optional[int] = None,
    owner_id: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    type_id: Optional[int] = None,
    subtype_id: Optional[int] = None,
    recipient: Optional[str] = None,
    tags: Optional[str] = None,
    flow: Optional[str] = None,
    trades_only: bool = False,
    holding_id: Optional[int] = None,
    limit: int = Query(100, le=1000),
    offset: int = 0,
    current_user: User = Depends(get_current_user)
):
    """Get transactions with optional filters.

    `flow` restricts to what one dashboard card counts: income, expense,
    savings, investment_buys, or investment_transfers (sent towards
    investments but not counted by Monthly Invested).
    """
    # Build filters dictionary
    filters = {}
    if flow:
        filters['flow'] = _check_flow(flow)
    if account_id:
        filters['account_id'] = account_id
    if owner_id:
        filters['owner_id'] = owner_id
    if start_date:
        filters['start_date'] = start_date
    if end_date:
        filters['end_date'] = end_date
    if type_id:
        filters['type_id'] = type_id
    if subtype_id:
        filters['subtype_id'] = subtype_id
    if recipient:
        filters['destinataire'] = recipient
    if tags:
        filters['tags'] = tags
    # Investment trades only, or the trades of one holding (its "See its trades").
    if trades_only:
        filters['trades_only'] = True
    if holding_id:
        filters['holding_id'] = holding_id
    if limit is not None:
        filters['limit'] = limit
    if offset is not None:
        filters['offset'] = offset

    # Get total count (ignores limit/offset) for pagination
    total = db.count_transactions(filters=filters if filters else None)

    transactions = db.get_transactions(filters=filters if filters else None)

    # Map transaction_date to date for frontend compatibility
    for transaction in transactions:
        if 'transaction_date' in transaction:
            transaction['date'] = transaction['transaction_date']
            # Keep transaction_date for backward compatibility

    # Refunds: what each expense has had paid back (refunded_amount,
    # refund_count) and which expense each refund pays back (refund_of).
    refund_info = db.get_refund_info([t['id'] for t in transactions])
    for transaction in transactions:
        transaction.update(refund_info.get(transaction['id'], {}))

    return {"transactions": transactions, "count": len(transactions), "total": total}

@router.get("/refundable")
def list_refundable_expenses(
    recipient: str = '',
    limit: int = Query(20, le=100),
    current_user: User = Depends(get_current_user),
):
    """A recipient's recent expenses that can still take a refund, with what
    is left to refund on each."""
    return {"expenses": db.get_refundable_expenses(recipient, limit)}


@router.get("/refundable/recipients")
def list_refund_recipients(current_user: User = Depends(get_current_user)):
    """Recipients with a recent expense that can still take a refund."""
    return {"recipients": db.get_refund_recipients()}


@router.get("/{transaction_id}")
def get_transaction(
    transaction_id: int,
    current_user: User = Depends(get_current_user)
):
    """Get specific transaction by ID"""
    transaction = db.get_transaction(transaction_id)
    if not transaction:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found"
        )

    # Map transaction_date to date for frontend compatibility
    if 'transaction_date' in transaction:
        transaction['date'] = transaction['transaction_date']

    return transaction

@router.post("/")
def create_transaction(
    transaction: TransactionCreate,
    current_user: User = Depends(get_current_user)
):
    """Create new transaction"""
    if transaction.refund_of_id:
        # Without this it would save as an ordinary expense, the opposite way round.
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Record a refund through /transactions/{id}/refunds")
    # Every transaction has a subcategory (the column is NOT NULL): say so
    # instead of failing on the database.
    if not transaction.subtype_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Choose a subcategory")
    # A trade's or loan payment's subcategory, picked by hand, gives a line with
    # nothing behind it: how three gold payments ended up as "Securities Purchase".
    if transaction.subtype_id in db.get_app_owned_subtype_ids():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=APP_OWNED_SUBTYPE)
    try:
        # Get transaction type category from database directly
        conn = db._get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT name, category FROM transaction_types WHERE id = ?", (transaction.type_id,))
            result = cursor.fetchone()

            if not result:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid transaction type: type_id {transaction.type_id} not found"
                )

            category = result['category']

            # A transfer moves money between two of your accounts. Without the
            # other one it would leave this account and count nowhere. Other
            # categories of that kind (Work expenses, Money borrowed) are meant
            # to count nowhere, and need no second account.
            if category == 'transfer':
                if result['name'] == 'Transfer' and not transaction.transfer_account_id:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                        detail="Choose the account the money goes to")
                if transaction.transfer_account_id == transaction.account_id:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                        detail="A transfer goes to another account")

            # Validate account exists
            cursor.execute("SELECT currency FROM accounts WHERE id = ?", (transaction.account_id,))
            account_result = cursor.fetchone()

            if not account_result:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid account: account_id {transaction.account_id} not found"
                )

            account_currency = account_result['currency']

            amount = _signed_amount(category, transaction.amount, transaction.transfer_account_id)

            # Determine destinataire - priority: explicit destinataire > transfer account name > description
            if transaction.destinataire:
                destinataire = transaction.destinataire
            elif category == 'transfer' and transaction.transfer_account_id:
                cursor.execute("SELECT name FROM accounts WHERE id = ?", (transaction.transfer_account_id,))
                dest_account_result = cursor.fetchone()
                if dest_account_result:
                    destinataire = dest_account_result['name']
                else:
                    destinataire = transaction.description
            else:
                destinataire = transaction.description
        finally:
            conn.close()

        # Auto-detect and set is_transfer flag
        # Transfers should update BOTH accounts (source and destination)
        is_transfer = bool(category == 'transfer' and transaction.transfer_account_id)

        # Add transaction - map API fields to database fields
        transaction_data = {
            'account_id': transaction.account_id,
            'transaction_date': transaction.date,  # API uses 'date', DB uses 'transaction_date'
            'amount': amount,
            'type_id': transaction.type_id,
            'subtype_id': transaction.subtype_id,
            'description': transaction.description,
            'destinataire': destinataire,
            'currency': account_currency,  # Use account's currency
            'transfer_account_id': transaction.transfer_account_id,
            'transfer_amount': transaction.transfer_amount,  # For cross-currency transfers
            'is_transfer': is_transfer,  # Auto-detected: True when it's a transfer with destination
            'confirmed': not transaction.is_pending,  # Inverted: pending=True means confirmed=False
            'tags': transaction.tags,
            'owner_id': transaction.owner_id,  # None = inherit from account
            # A debt payment is left out of recipient management, spelling included.
        }
        transaction_id = db.add_transaction(transaction_data)

        if not transaction_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Failed to create transaction"
            )

        # Check alerts after successful transaction creation
        # Wrap in try/except so alert failures don't block the transaction
        try:
            from alerts import AlertManager
            alert_mgr = AlertManager()
            if alert_mgr.config.get('email', {}).get('enabled', False):
                from datetime import date as date_cls
                today = date_cls.today()

                # Check budget alerts
                budget_data = db.get_budget_vs_actual(today.year, today.month)
                categories = budget_data.get('categories', [])

                # Transform budget data to format expected by check_budget_alerts
                budgets = []
                current_spending = {}
                for cat in categories:
                    budgets.append({
                        'category': cat['type_name'],
                        'limit': cat['budget']
                    })
                    current_spending[cat['type_name']] = cat['actual']

                # Check and send budget alerts
                alerts_list = alert_mgr.check_budget_alerts(budgets, current_spending)
                for alert in alerts_list:
                    # Check if already sent today
                    if not _is_alert_sent_today(alert):
                        alert_mgr.send_alert_notification(alert)
                        _mark_alert_sent(alert)

                # Check daily spending
                # Get today's transactions to calculate daily total
                today_filters = {
                    'start_date': today.isoformat(),
                    'end_date': today.isoformat()
                }
                daily_transactions = db.get_transactions(filters=today_filters)
                _display_currency = db.get_preference('display_currency', 'EUR')
                _exchange_rates = db.get_exchange_rates_map()
                daily_total = sum(
                    db.convert_with_rates(
                        income_and_expense(t.get('category'), t['amount'])[1],
                        t.get('account_currency', 'EUR'),
                        _display_currency,
                        _exchange_rates,
                    )
                    for t in daily_transactions
                )

                daily_alert = alert_mgr.check_daily_spending(daily_total)
                if daily_alert and not _is_alert_sent_today(daily_alert):
                    alert_mgr.send_alert_notification(daily_alert)
                    _mark_alert_sent(daily_alert)
        except Exception:
            # Don't block transaction creation if alerts fail
            pass

        return {
            "message": "Transaction created successfully",
            "transaction_id": transaction_id
        }

    except HTTPException:
        # Re-raise HTTP exceptions as-is
        raise
    except Exception as e:
        import traceback
        error_detail = f"Failed to create transaction: {str(e)}"
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error_detail
        )

@router.post("/bulk")
def create_transactions_bulk(
    transactions: List[TransactionCreate],
    current_user: User = Depends(get_current_user)
):
    """Create multiple transactions at once"""
    created_ids = []
    errors = []

    for idx, transaction in enumerate(transactions):
        if not transaction.subtype_id:
            errors.append({"index": idx, "error": "Choose a subcategory"})
            continue
        if transaction.subtype_id in db.get_app_owned_subtype_ids():
            errors.append({"index": idx, "error": APP_OWNED_SUBTYPE})
            continue
        try:
            # Get transaction type category from database directly
            conn = db._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute("SELECT category FROM transaction_types WHERE id = ?", (transaction.type_id,))
                result = cursor.fetchone()

                if not result:
                    errors.append({
                        "index": idx,
                        "error": "Invalid transaction type"
                    })
                    continue

                category = result['category']

                amount = _signed_amount(category, transaction.amount, transaction.transfer_account_id)

                # Get account currency
                cursor.execute("SELECT currency FROM accounts WHERE id = ?", (transaction.account_id,))
                account_result = cursor.fetchone()
                if not account_result:
                    errors.append({
                        "index": idx,
                        "error": f"Account {transaction.account_id} not found"
                    })
                    continue
                account_currency = account_result['currency']

                # Determine destinataire - priority: explicit destinataire > transfer account name > description
                if transaction.destinataire:
                    destinataire = transaction.destinataire
                elif category == 'transfer' and transaction.transfer_account_id:
                    cursor.execute("SELECT name FROM accounts WHERE id = ?", (transaction.transfer_account_id,))
                    dest_account_result = cursor.fetchone()
                    if dest_account_result:
                        destinataire = dest_account_result['name']
                    else:
                        destinataire = transaction.description
                else:
                    destinataire = transaction.description
            finally:
                conn.close()

            # Auto-detect and set is_transfer flag
            is_transfer = bool(category == 'transfer' and transaction.transfer_account_id)

            # Add transaction - map API fields to database fields
            transaction_data = {
                'account_id': transaction.account_id,
                'transaction_date': transaction.date,  # API uses 'date', DB uses 'transaction_date'
                'amount': amount,
                'type_id': transaction.type_id,
                'subtype_id': transaction.subtype_id,
                'description': transaction.description,
                'destinataire': destinataire,
                'currency': account_currency,  # Use account's currency
                'transfer_account_id': transaction.transfer_account_id,
                'transfer_amount': transaction.transfer_amount,  # For cross-currency transfers
                'is_transfer': is_transfer,  # Auto-detected: True when it's a transfer with destination
                'confirmed': not transaction.is_pending,  # Inverted: pending=True means confirmed=False
                'tags': transaction.tags,
                'owner_id': transaction.owner_id,  # None = inherit from account
            }
            transaction_id = db.add_transaction(transaction_data)

            if transaction_id:
                created_ids.append(transaction_id)
            else:
                errors.append({
                    "index": idx,
                    "error": "Failed to create transaction"
                })

        except Exception as e:
            errors.append({
                "index": idx,
                "error": str(e)
            })

    return {
        "message": f"Created {len(created_ids)} transactions",
        "created_count": len(created_ids),
        "created_ids": created_ids,
        "errors": errors
    }

@router.put("/{transaction_id}")
def update_transaction(
    transaction_id: int,
    transaction: TransactionUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update transaction"""
    # Get existing transaction
    existing = db.get_transaction(transaction_id)
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found"
        )

    # Update fields
    update_data = transaction.dict(exclude_unset=True)
    # A line keeps its own subcategory; it cannot be moved into one of the app's.
    new_subtype = update_data.get('subtype_id')
    if (new_subtype and new_subtype != existing.get('subtype_id')
            and new_subtype in db.get_app_owned_subtype_ids()):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=APP_OWNED_SUBTYPE)

    # Determine the transaction type category (use new type_id if provided, otherwise existing)
    type_id = update_data.get('type_id', existing.get('type_id'))

    # Get category from type_id to determine amount sign
    with db.db_connection(commit=False) as conn:
        result = conn.execute(
            "SELECT category FROM transaction_types WHERE id = ?", (type_id,)).fetchone()

    if not result:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid transaction type"
        )

    category = result['category']

    # Adjust amount sign based on category if amount is being updated
    if 'amount' in update_data:
        amount = update_data['amount']
        if existing.get('refund_of_id'):
            update_data['amount'] = abs(amount)  # a refund is money coming back
        else:
            update_data['amount'] = _signed_amount(
                category, amount,
                update_data.get('transfer_account_id', existing.get('transfer_account_id')))

    # Map API field names to database column names
    if 'date' in update_data:
        update_data['transaction_date'] = update_data.pop('date')

    if 'is_pending' in update_data:
        update_data['confirmed'] = not update_data.pop('is_pending')

    # Auto-detect and set is_transfer flag
    # Check if type_id or transfer_account_id changed
    if 'type_id' in update_data or 'transfer_account_id' in update_data:
        transfer_account_id = update_data.get('transfer_account_id', existing.get('transfer_account_id'))
        is_transfer = bool(category == 'transfer' and transfer_account_id)
        update_data['is_transfer'] = is_transfer

    # Handle destinataire field
    # If destinataire is None or empty, use a fallback value to prevent NOT NULL constraint violation
    if 'destinataire' in update_data and not update_data['destinataire']:
        # Use description as fallback, or existing destinataire
        update_data['destinataire'] = update_data.get('description', existing.get('description', ''))

    # Set destinataire - for transfers, use the receiving account name
    if 'description' in update_data or 'transfer_account_id' in update_data:
        if category == 'transfer':
            # Use the new transfer_account_id if provided, otherwise existing
            transfer_account_id = update_data.get('transfer_account_id', existing.get('transfer_account_id'))
            if transfer_account_id:
                with db.db_connection(commit=False) as conn:
                    account_result = conn.execute(
                        "SELECT name FROM accounts WHERE id = ?",
                        (transfer_account_id,)).fetchone()
                if account_result:
                    update_data['destinataire'] = account_result['name']
        elif (update_data.get('description') and not update_data.get('destinataire')
              and not existing.get('destinataire')):
            # The description stands in only when there is no recipient at all.
            # It used to replace the recipient on every edit that carried a
            # description, so editing "Lidl / weekly shop" renamed it "Weekly shop".
            update_data['destinataire'] = update_data['description']

    if update_data:
        try:
            success = db.update_transaction(transaction_id, update_data)
        except ValueError as e:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
        if not success:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Failed to update transaction"
            )

    return {"message": "Transaction updated successfully"}

class RefundPart(BaseModel):
    expense_id: int
    amount: float


class MakeRefund(BaseModel):
    # One expense taking the whole line, or several parts adding up to it.
    expense_id: Optional[int] = None
    parts: Optional[List[RefundPart]] = None


@router.post("/{transaction_id}/make-refund")
def make_refund(transaction_id: int, body: MakeRefund,
                current_user: User = Depends(get_current_user)):
    """Turn money that came in (filed as income by older versions) into a
    refund of the expense, or expenses, it pays back."""
    existing = db.get_transaction(transaction_id)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found")
    parts = ([p.dict() for p in body.parts] if body.parts
             else [{'expense_id': body.expense_id, 'amount': existing['amount']}]
             if body.expense_id else [])
    try:
        ids = db.make_refund(transaction_id, parts)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return {"message": "It is now a refund" + (" of those expenses" if len(ids) > 1 else " of that expense"),
            "transaction_ids": ids}


class Recategorize(BaseModel):
    transaction_ids: List[int]
    subtype_id: int


@router.post("/recategorize")
def recategorize(body: Recategorize, current_user: User = Depends(get_current_user)):
    """Give the lines ticked on the Transactions page another category and
    subcategory. A trade's or loan payment's lines, and refunds, are left out."""
    try:
        result = db.recategorize(body.transaction_ids, body.subtype_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    moved, skipped = result['moved'], result['skipped']
    message = f"Moved {moved} line{'s' if moved != 1 else ''}"
    if skipped:
        message += f"; {skipped} left as they are (trades, loan payments or refunds)"
    return {**result, "message": message}


@router.post("/{transaction_id}/refunds")
def create_refund(
    transaction_id: int,
    refund: RefundCreate,
    current_user: User = Depends(get_current_user),
):
    """Record a refund or reimbursement of an expense.

    It lands on whichever account received it, on its own date, and takes the
    expense's category so it lowers that category's spending in the month it
    arrives. Partial refunds are fine; together they cannot exceed the expense.
    """
    try:
        refund_id = db.add_refund(transaction_id, {
            'account_id': refund.account_id,
            'transaction_date': refund.date,
            'amount': refund.amount,
            'destinataire': refund.destinataire,
            'description': refund.description,
            'tags': refund.tags,
            'owner_id': refund.owner_id,
        })
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return {"message": "Refund recorded", "transaction_id": refund_id}


@router.delete("/{transaction_id}")
def delete_transaction(
    transaction_id: int,
    current_user: User = Depends(get_current_user)
):
    """Delete transaction"""
    try:
        success = db.delete_transaction(transaction_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to delete transaction"
        )

    return {"message": "Transaction deleted successfully"}

@router.post("/search")
def search_transactions(
    filter_data: TransactionFilter,
    current_user: User = Depends(get_current_user)
):
    """Advanced transaction search with filters"""
    transactions = db.search_transactions(
        account_id=filter_data.account_id,
        start_date=filter_data.start_date,
        end_date=filter_data.end_date,
        type_id=filter_data.type_id,
        subtype_id=filter_data.subtype_id,
        min_amount=filter_data.min_amount,
        max_amount=filter_data.max_amount,
        search_text=filter_data.search_text
    )

    # Map transaction_date to date for frontend compatibility
    for transaction in transactions:
        if 'transaction_date' in transaction:
            transaction['date'] = transaction['transaction_date']

    return {"transactions": transactions, "count": len(transactions)}

@router.get("/stats/summary")
def get_transaction_summary(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    account_id: Optional[int] = None,
    owner_id: Optional[int] = None,
    type_id: Optional[int] = None,
    subtype_id: Optional[int] = None,
    recipient: Optional[str] = None,
    tags: Optional[str] = None,
    flow: Optional[str] = None,
    trades_only: bool = False,
    holding_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Get transaction statistics summary in user's preferred currency.

    Accepts the same filters as the transaction list endpoint so that the
    Transactions page KPI cards can show totals for the whole filtered set,
    not just the transactions on the current page.
    """
    # Get user's preferred display currency
    display_currency = db.get_preference('display_currency', 'EUR')

    filters = {}
    if account_id:
        filters['account_id'] = account_id
    if start_date:
        filters['start_date'] = start_date
    if end_date:
        filters['end_date'] = end_date
    if owner_id:
        filters['owner_id'] = owner_id
    if type_id:
        filters['type_id'] = type_id
    if subtype_id:
        filters['subtype_id'] = subtype_id
    if recipient:
        filters['destinataire'] = recipient
    if tags:
        filters['tags'] = tags
    if flow:
        filters['flow'] = _check_flow(flow)
    if trades_only:
        filters['trades_only'] = True
    if holding_id:
        filters['holding_id'] = holding_id

    # No limit/offset: the summary always covers every matching transaction
    transactions = db.get_transactions(filters=filters if filters else None)

    # Every rate read once, each row converted at the rate of its own date
    rates = db.get_rate_book()

    # By category, signed: a refund lowers expenses; transfers count as neither.
    total_income = total_expense = 0.0
    for t in transactions:
        income, expense = income_and_expense(t.get('category'), t['amount'])
        if income or expense:
            currency, day = t.get('account_currency', 'EUR'), t['transaction_date']
            total_income += rates.convert(income, currency, display_currency, day)
            total_expense += rates.convert(expense, currency, display_currency, day)
    net_change = total_income - total_expense
    # Every matching row, transfers included: the only total that means
    # anything for a list of transfers such as the investment views.
    total_amount = sum(
        rates.convert(t['amount'], t.get('account_currency', 'EUR'), display_currency,
                      t['transaction_date'])
        for t in transactions
    )

    return {
        "total_transactions": len(transactions),
        "total_income": total_income,
        "total_expense": total_expense,
        "net_change": net_change,
        "total_amount": total_amount,
        "start_date": start_date,
        "end_date": end_date,
        "currency": display_currency
    }

@router.get("/stats/summary-by-owner")
def get_transaction_summary_by_owner(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Get transaction summary grouped by owner in user's preferred currency"""
    # Get user's preferred display currency
    display_currency = db.get_preference('display_currency', 'EUR')

    # Build SQL query to get income/expense by owner
    query = """
        SELECT
            o.id as owner_id,
            o.name as owner_name,
            a.currency as account_currency,
            t.transaction_date,
            -- By category, signed: a refund lowers expenses (see utils.income_and_expense)
            SUM(CASE WHEN tt.category = 'income' THEN t.amount ELSE 0 END) as income,
            SUM(CASE WHEN tt.category = 'expense' THEN -t.amount ELSE 0 END) as expense
        FROM transactions t
        JOIN accounts a ON t.account_id = a.id
        JOIN owners o ON COALESCE(t.owner_id, a.owner_id) = o.id
        JOIN transaction_types tt ON t.type_id = tt.id
        WHERE t.confirmed = 1
    """
    params = []

    if start_date:
        query += " AND t.transaction_date >= ?"
        params.append(start_date)
    if end_date:
        query += " AND t.transaction_date <= ?"
        params.append(end_date)

    # By day too: each day's amounts convert at that day's rate.
    query += " GROUP BY o.id, o.name, a.currency, t.transaction_date"

    # Opened only around the query itself, not while the query string is being
    # assembled — and closed on every path, including an exception.
    with db.db_connection(commit=False) as conn:
        rows = conn.execute(query, params).fetchall()

    # Aggregate by owner, converting currencies
    rates = db.get_rate_book()
    owner_totals = {}
    for row in rows:
        owner_id = row['owner_id']
        owner_name = row['owner_name']
        account_currency = row['account_currency'] or 'EUR'
        income = row['income'] or 0
        expense = row['expense'] or 0

        if owner_id not in owner_totals:
            owner_totals[owner_id] = {
                'owner_id': owner_id,
                'owner_name': owner_name,
                'income': 0,
                'expense': 0
            }

        # Convert to display currency
        day = row['transaction_date']
        owner_totals[owner_id]['income'] += rates.convert(income, account_currency, display_currency, day)
        owner_totals[owner_id]['expense'] += rates.convert(expense, account_currency, display_currency, day)

    return {
        "by_owner": list(owner_totals.values()),
        "start_date": start_date,
        "end_date": end_date,
        "currency": display_currency
    }


@router.post("/auto-categorize")
def auto_categorize_transaction(
    request: AutoCategorizeRequest,
    current_user: User = Depends(get_current_user)
):
    """
    Suggest a category for a transaction based on the recipient's history.

    Looks up all past transactions for this exact recipient, counts how often
    each (category, subcategory) pair was used, and returns the most frequent
    one. Confidence equals the percentage of past transactions that used that
    pair (e.g. 0.90 = 90 % of this recipient's transactions were Groceries).

    Returns 404 when the recipient has no history so the frontend knows to let
    the user categorize manually.
    """
    try:
        recipient = (request.recipient or "").strip()

        if not recipient:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No recipient provided — please categorize manually."
            )

        suggestions = db.get_category_suggestion_by_recipient(recipient)

        if not suggestions:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No history found for this recipient — please categorize manually."
            )

        # Top suggestion is the most frequent (category, subcategory) pair
        top = suggestions[0]

        return {
            "type_id":      top['type_id'],
            "type_name":    top['type_name'],
            "subtype_id":   top['subtype_id'],
            "subtype_name": top['subtype_name'],
            "confidence":   top['percentage'] / 100,  # 0.0–1.0
            "total_transactions": sum(s['count'] for s in suggestions),
            "all_suggestions": suggestions,  # full breakdown for UI if needed
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Auto-categorization failed: {str(e)}"
        )

@router.get("/categorizer/status")
def get_categorizer_status(current_user: User = Depends(get_current_user)):
    """Get categorizer model status and statistics"""
    try:
        transactions = db.get_transactions_for_prediction(months=0)
        categorized_txns = [
            t for t in transactions
            if t.get('type_id') and (t.get('destinataire') or t.get('description'))
        ]

        model_exists = os.path.exists(CATEGORIZER_MODEL_PATH)
        last_trained = None
        new_since_training = 0

        if model_exists:
            mtime = os.path.getmtime(CATEGORIZER_MODEL_PATH)
            last_trained = datetime.fromtimestamp(mtime).isoformat()
            # Count categorized transactions created after the model was last trained
            trained_dt = datetime.fromtimestamp(mtime)
            for t in categorized_txns:
                raw_created = t.get('created_at')
                if raw_created:
                    try:
                        created_dt = datetime.fromisoformat(str(raw_created).replace(' ', 'T'))
                        if created_dt > trained_dt:
                            new_since_training += 1
                    except (ValueError, TypeError):
                        pass

        model_info = categorizer.get_model_info()
        is_trained = model_info.get('trained', False)

        return {
            "is_trained": is_trained,
            "model_exists": model_exists,
            "last_trained": last_trained,
            "total_transactions": len(transactions),
            "categorized_transactions": len(categorized_txns),
            "ready_to_train": len(categorized_txns) >= 10,
            "ml_available": categorizer.model is not None or model_exists,
            "new_since_training": new_since_training,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get status: {str(e)}"
        )

@router.post("/train-categorizer")
def train_categorizer(current_user: User = Depends(get_current_user)):
    """Train the transaction categorizer with existing data"""
    try:
        # Use prediction query: LEFT JOIN (includes all transactions) + destinataire field
        transactions = db.get_transactions_for_prediction(months=0)

        if len(transactions) < 10:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Not enough transactions to train categorizer (minimum 10 required)"
            )

        # Filter to transactions that have a category AND at least one text field
        categorized_txns = [
            t for t in transactions
            if t.get('type_id') and (t.get('destinataire') or t.get('description'))
        ]

        if len(categorized_txns) < 10:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Not enough categorized transactions to train model (minimum 10 required)"
            )

        # Train the model
        training_samples, unique_categories = categorizer.train_model(categorized_txns)

        return {
            "message": "Categorizer trained successfully",
            "training_samples": training_samples,
            "unique_categories": unique_categories,
            "total_transactions": len(transactions),
            "categorized_transactions": len(categorized_txns),
            "trained_at": datetime.now().isoformat()
        }

    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e)
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Training failed: {str(e)}"
        )


@router.get("/tags/all")
def get_all_tags(
    limit: int = Query(100, le=500),
    current_user: User = Depends(get_current_user)
):
    """Get all distinct tags from transactions and envelopes"""
    tags = db.get_distinct_tags(limit=limit)
    return {"tags": tags, "count": len(tags)}

@router.get("/recipients/all")
def get_all_recipients(
    limit: int = Query(500, le=1000),
    current_user: User = Depends(get_current_user)
):
    """Names for the recipient field: the recipient catalogue, one entry per
    name whatever its case, plus the account, holding and creditor names that
    transfers, investments and debt payments carry. Managed at /api/recipients."""
    recipients = db.get_recipient_names(limit)
    return {"recipients": recipients, "count": len(recipients)}


@router.get("/export/csv")
def export_transactions_csv(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    account_id: Optional[int] = None,
    owner_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
):
    """Export transactions as CSV.

    database.export_to_json() existed but was never reachable, and there was no
    way at all to get the ledger out of the app — the first thing anyone wants
    at tax time.
    """
    import csv
    import io

    from fastapi.responses import StreamingResponse

    filters = {}
    if start_date:
        filters["start_date"] = start_date
    if end_date:
        filters["end_date"] = end_date
    if account_id:
        filters["account_id"] = account_id
    if owner_id:
        filters["owner_id"] = owner_id
    # get_transactions applies a default limit; exporting must not truncate.
    filters["limit"] = 1_000_000

    transactions = db.get_transactions(filters=filters or None)

    columns = [
        ("transaction_date", "Date"),
        ("account_name", "Account"),
        ("destinataire", "Payee"),
        ("description", "Description"),
        ("type_name", "Category"),
        ("subtype_name", "Subcategory"),
        ("amount", "Amount"),
        ("currency", "Currency"),
        ("tags", "Tags"),
        ("confirmed", "Confirmed"),
    ]

    buffer = io.StringIO()
    # utf-8-sig: Excel reads a plain UTF-8 CSV as latin-1 and mangles accents.
    writer = csv.writer(buffer, quoting=csv.QUOTE_MINIMAL)
    writer.writerow([label for _, label in columns])
    for tx in transactions:
        writer.writerow([tx.get(key, "") for key, _ in columns])

    buffer.seek(0)
    stamp = datetime.now().strftime("%Y%m%d")
    return StreamingResponse(
        iter([buffer.getvalue().encode("utf-8-sig")]),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="transactions_{stamp}.csv"'
        },
    )

