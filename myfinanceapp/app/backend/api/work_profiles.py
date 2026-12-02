"""
Work Profiles API endpoints
Manage work profiles for calculating work hours from expenses
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from typing import Literal, Optional
import sys, os
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
from api.auth import get_current_user, User

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py

class WorkProfileCreate(BaseModel):
    owner_id: int
    # 'lines': the salary is the average of the salary lines recorded over the
    # last salary_months months; 'manual': the monthly_salary typed.
    salary_source: Literal['manual', 'lines'] = 'manual'
    salary_months: int = Field(default=12, ge=1, le=36)
    monthly_salary: Optional[float] = Field(default=None, gt=0, description="Monthly salary must be greater than 0")
    working_hours_per_month: float = Field(..., gt=0, le=744, description="Working hours must be between 0 and 744 (max 31 days x 24 hours)")
    currency: str = 'EUR'
    tax_rate: Optional[float] = Field(default=0.0, ge=0, le=100, description="Tax rate percentage (0-100)")

class WorkProfileUpdate(BaseModel):
    salary_source: Optional[Literal['manual', 'lines']] = None
    salary_months: Optional[int] = Field(default=None, ge=1, le=36)
    monthly_salary: Optional[float] = Field(default=None, gt=0, description="Monthly salary must be greater than 0")
    working_hours_per_month: Optional[float] = Field(default=None, gt=0, le=744, description="Working hours must be between 0 and 744")
    currency: Optional[str] = None
    tax_rate: Optional[float] = Field(default=None, ge=0, le=100, description="Tax rate percentage (0-100)")

@router.get("/")
def get_all_work_profiles(
    display_currency: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Get all work profiles with optional currency conversion for aggregation"""
    profiles = db.get_all_work_profiles()

    # The hourly rate is in force already (from the salary lines or as typed).
    for profile in profiles:
        # Convert to display currency if specified
        if display_currency and profile.get('currency') != display_currency:
            profile['hourly_rate_converted'] = db.convert_currency(
                profile['hourly_rate'],
                profile.get('currency', 'EUR'),
                display_currency
            )
            profile['monthly_salary_converted'] = db.convert_currency(
                profile['monthly_salary'],
                profile.get('currency', 'EUR'),
                display_currency
            )
        else:
            # Same currency or no conversion requested
            profile['hourly_rate_converted'] = profile['hourly_rate']
            profile['monthly_salary_converted'] = profile['monthly_salary']

    return {"work_profiles": profiles, "display_currency": display_currency}

@router.get("/{owner_id}")
def get_work_profile(owner_id: int, current_user: User = Depends(get_current_user)):
    """Get work profile for specific owner"""
    profile = db.get_work_profile(owner_id)

    if not profile:
        raise HTTPException(status_code=404, detail="Work profile not found")

    return profile

@router.post("/")
def create_or_update_work_profile(
    profile: WorkProfileCreate,
    current_user: User = Depends(get_current_user)
):
    """Create or update work profile"""
    profile_data = profile.model_dump()
    if profile_data['salary_source'] == 'manual' and not profile_data.get('monthly_salary'):
        raise HTTPException(status_code=400, detail="Enter the monthly salary, or take it from your salary lines")

    # The typed rate; from the salary lines it is worked out on every read.
    salary = profile_data.get('monthly_salary') or 0
    hours = profile_data['working_hours_per_month']
    profile_data['hourly_rate'] = salary / hours if hours > 0 else 0

    owner_id = db.add_or_update_work_profile(profile_data)

    return {"message": "Work profile saved successfully", "owner_id": owner_id}

@router.put("/{owner_id}")
def update_work_profile(
    owner_id: int,
    profile: WorkProfileUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update existing work profile"""
    # Get existing profile
    existing = db.get_work_profile(owner_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Work profile not found")

    # Merge updates with existing data
    updates = profile.model_dump(exclude_unset=True)
    profile_data = {**existing, **updates, 'owner_id': owner_id}

    # The typed rate; from the salary lines it is worked out on every read.
    salary = profile_data.get('monthly_salary') or 0
    hours = profile_data['working_hours_per_month']
    profile_data['hourly_rate'] = salary / hours if hours > 0 else 0

    db.add_or_update_work_profile(profile_data)

    return {"message": "Work profile updated successfully"}

@router.delete("/{owner_id}")
def delete_work_profile(owner_id: int, current_user: User = Depends(get_current_user)):
    """Delete work profile"""
    success = db.delete_work_profile(owner_id)

    if not success:
        raise HTTPException(status_code=404, detail="Work profile not found")

    return {"message": "Work profile deleted successfully"}

@router.post("/calculate")
def calculate_work_hours(
    amount: float,
    owner_id: int,
    amount_currency: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """Calculate work hours required for a given amount with optional currency conversion"""
    profile = db.get_work_profile(owner_id)

    if not profile:
        raise HTTPException(status_code=404, detail="Work profile not found")

    if profile['working_hours_per_month'] <= 0:
        raise HTTPException(status_code=400, detail="Invalid working hours")

    hourly_rate = profile['hourly_rate']

    if hourly_rate <= 0:
        raise HTTPException(status_code=400, detail=(
            "No salary found in your salary lines for this period"
            if profile.get('salary_source') == 'lines' else "Invalid hourly rate"))

    profile_currency = profile.get('currency', 'EUR')
    original_amount = amount
    original_currency = amount_currency or profile_currency
    converted_amount = amount
    exchange_rate = 1.0

    # Convert amount to profile's currency if different
    if amount_currency and amount_currency != profile_currency:
        converted_amount = db.convert_currency(amount, amount_currency, profile_currency)
        if amount > 0:
            exchange_rate = converted_amount / amount

    work_hours = converted_amount / hourly_rate
    work_days = work_hours / 8  # Assuming 8-hour workday
    work_weeks = work_days / 5  # Assuming 5-day workweek
    work_months = work_weeks / 4  # Approximately 4 weeks per month

    return {
        "original_amount": original_amount,
        "original_currency": original_currency,
        "converted_amount": converted_amount,
        "profile_currency": profile_currency,
        "exchange_rate": exchange_rate,
        "hourly_rate": hourly_rate,
        "work_hours": work_hours,
        "work_days": work_days,
        "work_weeks": work_weeks,
        "work_months": work_months,
        "minutes": work_hours * 60
    }
