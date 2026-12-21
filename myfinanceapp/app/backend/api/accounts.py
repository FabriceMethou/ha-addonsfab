"""
Accounts API endpoints
Manage accounts, banks, and owners
"""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from typing import Any, Dict, List, Optional
import sys
import os
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
from api.auth import get_current_user, User

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py

# Pydantic models
class AccountCreate(BaseModel):
    name: Optional[str] = None
    bank_id: int
    owner_id: int
    account_type: str
    balance: float
    currency: str = "EUR"
    opening_date: Optional[str] = None
    opening_balance: Optional[float] = None
    linked_account_id: Optional[int] = None
    #: Optional: the last digits of its account number, and of each of its
    #: cards, as the bank shows them.
    number_ending: Optional[str] = None
    card_endings: Optional[List[str]] = None

class AccountUpdate(BaseModel):
    name: Optional[str] = None
    bank_id: Optional[int] = None
    owner_id: Optional[int] = None
    account_type: Optional[str] = None
    balance: Optional[float] = None
    currency: Optional[str] = None
    opening_date: Optional[str] = None
    opening_balance: Optional[float] = None
    linked_account_id: Optional[int] = None
    number_ending: Optional[str] = None
    card_endings: Optional[List[str]] = None


def _ending(value: Optional[str]) -> Optional[str]:
    """ "••9786" → "9786": the last 4 to 6 digits, never a whole number."""
    digits = ''.join(c for c in (value or '') if c not in ' •·*.')
    if not digits:
        return None
    if not (digits.isdigit() and 4 <= len(digits) <= 6):
        raise HTTPException(status_code=400,
                            detail=f"\"{value}\": type the last 4 digits, like 9786 (6 at most)")
    return digits


def _endings_of(account: Dict[str, Any]) -> List[str]:
    return [e for e in f"{account.get('number_ending') or ''},{account.get('card_endings') or ''}".split(',') if e]


def checked_endings(data: Dict[str, Any], account_id: Optional[int] = None) -> None:
    """The endings of an account's number and cards (2.69.0), both optional,
    tidied in `data` (number_ending "9786", card_endings "1234,5678"). Each
    names one account, so a payment or a statement goes to it without
    guessing: one already on another account is refused."""
    if 'number_ending' in data:
        data['number_ending'] = _ending(data['number_ending'])
    if 'card_endings' in data:
        cards = []
        for value in data['card_endings'] or []:
            card = _ending(value)
            if card and card not in cards:
                cards.append(card)
        data['card_endings'] = ','.join(cards) or None
    current = db.get_account(account_id) if account_id else {}
    mine = _endings_of({k: data.get(k, (current or {}).get(k))
                        for k in ('number_ending', 'card_endings')})
    for other in db.get_accounts():
        if other['id'] == account_id:
            continue
        for ending in mine:
            if any(ending.endswith(e) or e.endswith(ending) for e in _endings_of(other)):
                raise HTTPException(status_code=400,
                                    detail=f"••{ending} is already on {other['name']}")


class StatementValue(BaseModel):
    """What a savings contract is worth according to its provider, on a date.
    A null value clears it: the line goes back to what was paid in."""
    value: Optional[float] = None
    date: Optional[str] = None


def checked_statement(statement: "StatementValue"):
    """The value and date to store, or a 400 saying what is wrong."""
    from datetime import date as _date
    if statement.value is None:
        return None, None
    if statement.value < 0:
        raise HTTPException(status_code=400, detail="The value cannot be negative")
    try:
        on = _date.fromisoformat(statement.date or "")
    except ValueError:
        raise HTTPException(status_code=400, detail="Give the date of the statement (YYYY-MM-DD)")
    if on > _date.today():
        raise HTTPException(status_code=400, detail="The statement date cannot be in the future")
    return round(statement.value, 2), on.isoformat()


class BankCreate(BaseModel):
    name: str

class BankUpdate(BaseModel):
    name: str

class OwnerCreate(BaseModel):
    name: str

class OwnerUpdate(BaseModel):
    name: str

class BalanceValidationCreate(BaseModel):
    account_id: int
    validation_date: str
    actual_balance: float
    notes: Optional[str] = None

@router.get("/")
def get_accounts(current_user: User = Depends(get_current_user)):
    """Get all accounts"""
    accounts = db.get_accounts()
    return {"accounts": accounts}


@router.post("/")
def create_account(
    account: AccountCreate,
    current_user: User = Depends(get_current_user)
):
    """Create new account"""
    # Validate that investment accounts have a linked account
    if account.account_type == 'investment' and not account.linked_account_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Investment accounts must have a linked account for cash movements"
        )

    account_name = (account.name or "").strip()
    if not account_name:
        account_name = f"{account.account_type.title()} Account"

    account_data = {
        'name': account_name,
        'bank_id': account.bank_id,
        'owner_id': account.owner_id,
        'account_type': account.account_type,
        'balance': account.balance,
        'currency': account.currency,
        'opening_date': account.opening_date,
        'opening_balance': account.opening_balance if account.opening_balance is not None else account.balance,
        'linked_account_id': account.linked_account_id,
        'number_ending': account.number_ending,
        'card_endings': account.card_endings,
    }
    checked_endings(account_data)
    account_id = db.add_account(account_data)

    if not account_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create account"
        )

    return {"message": "Account created successfully", "account_id": account_id}

@router.put("/{account_id}")
def update_account(
    account_id: int,
    account: AccountUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update account"""
    # Get existing account
    all_accounts = db.get_accounts()
    existing = next((a for a in all_accounts if a['id'] == account_id), None)
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Account not found"
        )

    # Update fields
    update_data = account.model_dump(exclude_unset=True)
    if 'name' in update_data:
        update_data['name'] = update_data['name'].strip() if update_data['name'] else ''
        if not update_data['name']:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Account name cannot be empty"
            )

    # The balance comes from the transactions; the edit form sends back the one
    # it loaded, which may be out of date by now. It is set only on creation.
    update_data.pop('balance', None)
    checked_endings(update_data, account_id)

    if update_data:
        try:
            success = db.update_account(account_id, update_data)
        except ValueError as e:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
        if not success:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Failed to update account"
            )

    return {"message": "Account updated successfully"}

@router.put("/{account_id}/statement")
def set_account_statement(
    account_id: int,
    statement: StatementValue,
    current_user: User = Depends(get_current_user)
):
    """An investment account without holdings (a gold savings plan): what its
    provider says it is worth on a date. Payments after it are added to it."""
    value, on = checked_statement(statement)
    try:
        db.set_account_statement(account_id, value, on)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"message": "Value saved" if value is not None else "Value cleared",
            "balance": db.get_account(account_id)["balance"]}

@router.delete("/{account_id}")
def delete_account(
    account_id: int,
    current_user: User = Depends(get_current_user)
):
    """Delete account"""
    success = db.delete_account(account_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to delete account. Make sure there are no transactions linked to it."
        )

    return {"message": "Account deleted successfully"}

# Banks endpoints
@router.get("/banks/all")
def get_banks(current_user: User = Depends(get_current_user)):
    """Get all banks"""
    banks = db.get_banks()
    return {"banks": banks}

@router.get("/banks/{bank_id}")
def get_bank(bank_id: int, current_user: User = Depends(get_current_user)):
    """Get specific bank by ID"""
    banks = db.get_banks()
    bank = next((b for b in banks if b['id'] == bank_id), None)
    if not bank:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bank not found"
        )
    return bank

@router.post("/banks/")
def create_bank(
    bank: BankCreate,
    current_user: User = Depends(get_current_user)
):
    """Create new bank"""
    bank_id = db.add_bank(bank.name)

    if not bank_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create bank"
        )

    return {"message": "Bank created successfully", "bank_id": bank_id}

@router.put("/banks/{bank_id}")
def update_bank(
    bank_id: int,
    bank: BankUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update bank"""
    success = db.update_bank(bank_id, bank.name)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to update bank"
        )

    return {"message": "Bank updated successfully"}

@router.delete("/banks/{bank_id}")
def delete_bank(
    bank_id: int,
    current_user: User = Depends(get_current_user)
):
    """Delete bank"""
    success = db.delete_bank(bank_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to delete bank. Make sure there are no accounts linked to it."
        )

    return {"message": "Bank deleted successfully"}

# Owners endpoints
@router.get("/owners/all")
def get_owners(current_user: User = Depends(get_current_user)):
    """Get all owners"""
    owners = db.get_owners()
    return {"owners": owners}

@router.get("/owners/{owner_id}")
def get_owner(owner_id: int, current_user: User = Depends(get_current_user)):
    """Get specific owner by ID"""
    owners = db.get_owners()
    owner = next((o for o in owners if o['id'] == owner_id), None)
    if not owner:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Owner not found"
        )
    return owner

@router.post("/owners/")
def create_owner(
    owner: OwnerCreate,
    current_user: User = Depends(get_current_user)
):
    """Create new owner"""
    owner_id = db.add_owner(owner.name)

    if not owner_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create owner"
        )

    return {"message": "Owner created successfully", "owner_id": owner_id}

@router.put("/owners/{owner_id}")
def update_owner(
    owner_id: int,
    owner: OwnerUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update owner"""
    success = db.update_owner(owner_id, owner.name)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to update owner"
        )

    return {"message": "Owner updated successfully"}

@router.delete("/owners/{owner_id}")
def delete_owner(
    owner_id: int,
    current_user: User = Depends(get_current_user)
):
    """Delete owner"""
    success = db.delete_owner(owner_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to delete owner. Make sure there are no accounts linked to it."
        )

    return {"message": "Owner deleted successfully"}

@router.get("/summary/balances")
def get_account_balances_summary(current_user: User = Depends(get_current_user)):
    """Get summary of account balances by owner in user's preferred currency"""
    # Get user's preferred display currency
    display_currency = db.get_preference('display_currency', 'EUR')

    accounts = db.get_accounts()
    owners = db.get_owners()

    summary = []
    for owner in owners:
        owner_accounts = [a for a in accounts if a['owner_id'] == owner['id']]
        # Convert each account balance to display currency
        total_balance = sum(
            db.convert_currency(a['balance'], a.get('currency', 'EUR'), display_currency)
            for a in owner_accounts
        )
        summary.append({
            "owner_id": owner['id'],
            "owner_name": owner['name'],
            "total_balance": total_balance,
            "account_count": len(owner_accounts),
            "accounts": owner_accounts
        })

    return {"summary": summary, "currency": display_currency}

# Balance Validation endpoints
@router.post("/validations/")
def create_balance_validation(
    validation: BalanceValidationCreate,
    current_user: User = Depends(get_current_user)
):
    """Create a new balance validation for an account"""
    # Get current system balance for the account
    account = db.get_account(validation.account_id)
    if not account:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Account not found"
        )

    system_balance = account['balance']
    difference = validation.actual_balance - system_balance
    is_match = abs(difference) < 0.01  # Consider match if difference is less than 1 cent

    validation_data = {
        'account_id': validation.account_id,
        'validation_date': validation.validation_date,
        'system_balance': system_balance,
        'actual_balance': validation.actual_balance,
        'difference': difference,
        'is_match': is_match,
        'notes': validation.notes
    }

    validation_id = db.add_balance_validation(validation_data)

    if not validation_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create balance validation"
        )

    response = {
        "message": "Balance validation created successfully",
        "validation_id": validation_id,
        "is_match": is_match,
        "difference": difference,
    }

    if not is_match:
        # A discrepancy used to be recorded and then forgotten. Hand back what
        # can actually be done about it, and the period to compare, so the UI
        # can open the reconciliation already filled in.
        previous = db.get_balance_validations(validation.account_id, limit=2)
        since = next((v['validation_date'] for v in previous
                      if v['id'] != validation_id), None)
        response["next_steps"] = {
            "reconcile": {
                "account_id": validation.account_id,
                "start_date": since,
                "end_date": validation.validation_date,
            },
            "hint": "Compare this period against a bank statement to find the transaction behind the gap.",
        }

    return response


@router.get("/{account_id}/validations")
def get_account_validations(
    account_id: int,
    limit: int = 10,
    current_user: User = Depends(get_current_user)
):
    """Get validation history for an account"""
    account = db.get_account(account_id)
    if not account:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Account not found"
        )

    validations = db.get_balance_validations(account_id, limit)
    return {"validations": validations}


@router.post("/recalculate-balances")
def recalculate_all_balances(
    current_user: User = Depends(get_current_user)
):
    """
    Recalculate all account balances from scratch based on transactions.

    This will:
    1. Reset all accounts to their opening balances
    2. Process all confirmed transactions (including linked investment transactions)
    3. Skip transactions dated before account opening dates

    Use this to fix balance inconsistencies or after fixing historical data.
    """
    try:
        result = db.recalculate_all_balances()
        return {
            "message": "Balances recalculated successfully",
            "accounts_updated": result['accounts_updated'],
            "transactions_processed": result['transactions_processed'],
            "historical_skipped": result['historical_skipped']
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to recalculate balances: {str(e)}"
        )
