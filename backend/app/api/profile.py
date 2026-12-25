from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.models import User
from app.db.session import get_db
from app.schemas.auth import ProfileUpdateRequest, UserProfile
from app.services.auth import update_user_profile

router = APIRouter(prefix="/profile", tags=["profile"])


@router.get("", response_model=UserProfile)
async def get_profile(current_user: User = Depends(get_current_user)) -> UserProfile:
    """Fetch the authenticated user's profile."""
    return UserProfile.model_validate(current_user)


@router.patch("", response_model=UserProfile)
async def patch_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserProfile:
    """Update address, diet, allergens, default budget, or name."""
    updated = await update_user_profile(db, current_user, payload)
    return UserProfile.model_validate(updated)
