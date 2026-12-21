"""
Currencies API endpoints
Manage currencies and exchange rates
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional
import sys, os
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
from api.auth import get_current_user, User
import exchange_rates

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py

class CurrencyCreate(BaseModel):
    code: str  # e.g., "USD", "GBP"
    name: str  # e.g., "US Dollar"
    symbol: Optional[str] = ""  # e.g., "$"
    exchange_rate_to_eur: float = 1.0  # Exchange rate against EUR

class CurrencyUpdate(BaseModel):
    name: Optional[str] = None
    symbol: Optional[str] = None
    exchange_rate_to_eur: Optional[float] = None
    is_active: Optional[bool] = None

@router.get("/")
def get_currencies(active_only: bool = True, current_user: User = Depends(get_current_user)):
    """Get all currencies, each with where its rate comes from: 'ecb' (updated
    daily) or 'manual' (typed in Settings)."""
    currencies = db.get_currencies(active_only=active_only)
    sources = db.get_rate_sources()
    for currency in currencies:
        currency['rate_source'] = 'base' if currency['code'] == 'EUR' else sources.get(currency['code'], 'manual')
    return {"currencies": currencies}


def _rate_status() -> dict:
    return {
        "auto_refresh": str(db.get_preference(exchange_rates.ENABLED_PREFERENCE, 'true')).lower() != 'false',
        "rates_date": db.get_preference('last_rate_date', None),
        "last_refresh": db.get_preference(exchange_rates.LAST_RUN_PREFERENCE, None),
        "source": "European Central Bank (api.frankfurter.dev)",
    }


@router.get("/rates/status")
def rate_status(current_user: User = Depends(get_current_user)):
    """Whether the daily ECB update is on, and the date of the latest rates."""
    return _rate_status()


@router.post("/rates/refresh")
def refresh_rates(current_user: User = Depends(get_current_user)):
    """Fetch the ECB rates now (admin only)."""
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only an admin can update the exchange rates")
    try:
        result = exchange_rates.refresh(db)
    except Exception as e:
        raise HTTPException(status_code=502,
                            detail=f"The exchange rates could not be fetched: {e}")
    return {**result, **_rate_status()}


@router.post("/")
def create_currency(currency: CurrencyCreate, current_user: User = Depends(get_current_user)):
    """Create new currency"""
    currency_data = {
        'code': currency.code.upper(),
        'name': currency.name,
        'symbol': currency.symbol,
        'exchange_rate_to_eur': currency.exchange_rate_to_eur,
        'is_active': 1
    }

    try:
        currency_id = db.add_currency(currency_data)
        return {"message": "Currency created", "currency_id": currency_id}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.put("/{code}")
def update_currency(code: str, currency: CurrencyUpdate, current_user: User = Depends(get_current_user)):
    """Update currency"""
    # Convert is_active boolean to integer for database
    update_data = currency.model_dump(exclude_unset=True)
    if 'is_active' in update_data:
        update_data['is_active'] = 1 if update_data['is_active'] else 0
        # An inactive currency has no rate: its accounts would count 1:1.
        if not update_data['is_active'] and any(
                acc['currency'] == code.upper() for acc in db.get_accounts()):
            raise HTTPException(
                status_code=400,
                detail="This currency is used by accounts: it cannot be switched off")
    if update_data.get('exchange_rate_to_eur') is not None and update_data['exchange_rate_to_eur'] <= 0:
        raise HTTPException(status_code=400, detail="Rate must be greater than zero")

    success = db.update_currency(code.upper(), **update_data)
    if not success:
        raise HTTPException(status_code=400, detail="Failed to update currency")
    return {"message": "Currency updated"}

@router.delete("/{code}")
def delete_currency(code: str, current_user: User = Depends(get_current_user)):
    """Delete currency (soft delete)"""
    # Check if currency is being used by any accounts
    accounts = db.get_accounts()
    if any(acc['currency'] == code.upper() for acc in accounts):
        raise HTTPException(
            status_code=400,
            detail="Cannot delete currency that is in use by accounts. Please change account currencies first."
        )

    success = db.delete_currency(code.upper())
    if not success:
        raise HTTPException(status_code=400, detail="Failed to delete currency")
    return {"message": "Currency deleted"}

@router.get("/account-types/list")
def get_account_types(current_user: User = Depends(get_current_user)):
    """Get list of valid account types"""
    account_types = db.get_account_types()
    return {"account_types": account_types}
