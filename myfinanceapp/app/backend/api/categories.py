"""
Categories API endpoints
Manage transaction types and subtypes
"""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from typing import List, Optional
import sys
import os
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deps import lazy_db
from database import _APP_MANAGED_TYPE_NAMES as APP_MANAGED_TYPE_NAMES
from api.auth import get_current_user, User

router = APIRouter()

# Resolved centrally so every module reads and writes the same database.
# These used to recompute it from __file__ + DATABASE_PATH, which ignored
# DATA_DIR and could point auth at a different file from everything else.
from deps import DB_PATH
db = lazy_db   # built on first use; see backend/deps.py

# Pydantic models
class TypeCreate(BaseModel):
    name: str
    category: str = "expense"  # expense, income, transfer
    icon: Optional[str] = None
    color: str = "#808080"

class TypeUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    icon: Optional[str] = None
    color: Optional[str] = None

class SubtypeCreate(BaseModel):
    type_id: int
    name: str

class SubtypeUpdate(BaseModel):
    type_id: Optional[int] = None
    name: Optional[str] = None

@router.get("/types")
def get_types(current_user: User = Depends(get_current_user)):
    """Get all transaction types"""
    types = db.get_types()
    return {"types": types}

@router.get("/types/{type_id}")
def get_type(type_id: int, current_user: User = Depends(get_current_user)):
    """Get specific transaction type by ID"""
    types = db.get_types()
    type_obj = next((t for t in types if t['id'] == type_id), None)
    if not type_obj:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction type not found"
        )
    return type_obj

@router.post("/types")
def create_type(
    type_data: TypeCreate,
    current_user: User = Depends(get_current_user)
):
    """Create new transaction type"""
    type_id = db.add_type(
        name=type_data.name,
        category=type_data.category,
        icon=type_data.icon,
        color=type_data.color
    )

    if not type_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create transaction type"
        )

    return {"message": "Transaction type created successfully", "type_id": type_id}

@router.put("/types/{type_id}")
def update_type(
    type_id: int,
    type_data: TypeUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update transaction type"""
    update_data = type_data.model_dump(exclude_unset=True)
    if not update_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No fields to update"
        )

    try:
        success = db.update_type(type_id, update_data)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to update transaction type"
        )

    return {"message": "Transaction type updated successfully"}

@router.delete("/types/{type_id}")
def delete_type(
    type_id: int,
    current_user: User = Depends(get_current_user)
):
    """Delete transaction type"""
    try:
        success = db.delete_type(type_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to delete transaction type. Make sure there are no transactions using it."
        )

    return {"message": "Transaction type deleted successfully"}

# Subtypes endpoints
@router.get("/subtypes")
def get_subtypes(
    type_id: Optional[int] = None,
    current_user: User = Depends(get_current_user)
):
    """Get all transaction subtypes, optionally filtered by type"""
    subtypes = db.get_subtypes(type_id=type_id)
    return {"subtypes": subtypes}

@router.get("/subtypes/{subtype_id}")
def get_subtype(
    subtype_id: int,
    current_user: User = Depends(get_current_user)
):
    """Get specific transaction subtype by ID"""
    subtypes = db.get_subtypes()
    subtype = next((s for s in subtypes if s['id'] == subtype_id), None)
    if not subtype:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction subtype not found"
        )
    return subtype

@router.post("/subtypes")
def create_subtype(
    subtype_data: SubtypeCreate,
    current_user: User = Depends(get_current_user)
):
    """Create new transaction subtype"""
    subtype_id = db.add_subtype(subtype_data.type_id, subtype_data.name)

    if not subtype_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create transaction subtype"
        )

    return {"message": "Transaction subtype created successfully", "subtype_id": subtype_id}

@router.put("/subtypes/{subtype_id}")
def update_subtype(
    subtype_id: int,
    subtype_data: SubtypeUpdate,
    current_user: User = Depends(get_current_user)
):
    """Update transaction subtype"""
    update_data = subtype_data.model_dump(exclude_unset=True)
    if not update_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No fields to update"
        )

    try:
        success = db.update_subtype(subtype_id, update_data)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to update transaction subtype"
        )

    return {"message": "Transaction subtype updated successfully"}

@router.delete("/subtypes/{subtype_id}")
def delete_subtype(
    subtype_id: int,
    current_user: User = Depends(get_current_user)
):
    """Delete transaction subtype"""
    try:
        success = db.delete_subtype(subtype_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to delete transaction subtype. Make sure there are no transactions using it."
        )

    return {"message": "Transaction subtype deleted successfully"}

class MoveRows(BaseModel):
    to_subtype_id: int


@router.post("/subtypes/{subtype_id}/move-rows")
def move_subtype_rows(subtype_id: int, move: MoveRows,
                      current_user: User = Depends(get_current_user)):
    """Move the lines entered by hand under a subcategory to another one,
    e.g. before deleting it."""
    try:
        moved = db.move_subtype_rows(subtype_id, move.to_subtype_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return {"message": f"Moved {moved} line{'s' if moved != 1 else ''}", "moved": moved}


@router.get("/hierarchy")
def get_category_hierarchy(current_user: User = Depends(get_current_user)):
    """Get full category hierarchy (types with their subtypes)"""
    types = db.get_types()
    subtypes = db.get_subtypes()
    app_owned = db.get_app_owned_subtype_ids()
    usage = db.category_usage()

    hierarchy = []
    for type_obj in types:
        type_subtypes = [{**s, 'app_owned': s['id'] in app_owned,
                          'transaction_count': usage.get(s['id'], {}).get('count', 0),
                          # Entered by hand: what "Move its lines" can move.
                          'manual_count': usage.get(s['id'], {}).get('manual', 0)}
                         for s in subtypes if s['type_id'] == type_obj['id']]
        hierarchy.append({
            **type_obj,
            # Looked up by name by the app: no rename, no delete, no kind change.
            "app_managed": type_obj['name'] in APP_MANAGED_TYPE_NAMES,
            "transaction_count": sum(s['transaction_count'] for s in type_subtypes),
            "subtypes": type_subtypes
        })

    return {"categories": hierarchy}


# ── Categorization rules (2.33.0) ────────────────────────────────────────────
# "Lines whose shop or description contains REWE go to Food › Groceries."
# Applied in the add window (typed lines and bank statement lines) and to the
# payments the phone collects; a rule wins over the suggestion from past lines.

class RuleIn(BaseModel):
    match_text: str
    subtype_id: int


@router.get("/rules")
def list_rules(current_user: User = Depends(get_current_user)):
    return {"rules": db.list_category_rules()}


@router.post("/rules")
def save_rule(rule: RuleIn, current_user: User = Depends(get_current_user)):
    """Add a rule; the same text again moves the existing rule instead."""
    try:
        return db.save_category_rule(rule.match_text, rule.subtype_id)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.delete("/rules/{rule_id}")
def delete_rule(rule_id: int, current_user: User = Depends(get_current_user)):
    if not db.delete_category_rule(rule_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rule not found")
    return {"message": "Rule deleted"}


@router.get("/rules/match")
def match_rule(recipient: Optional[str] = None, description: Optional[str] = None,
               current_user: User = Depends(get_current_user)):
    """The rule that files a line with this shop or description, if any."""
    return {"rule": db.match_category_rule(recipient, description)}
