from datetime import datetime, timedelta, timezone
import uuid

from fastapi import HTTPException, status
import jwt
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.models import User
from app.schemas.auth import ProfileUpdateRequest, SignupRequest

password_hasher = PasswordHash.recommended()


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2."""
    return password_hasher.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored Argon2 hash."""
    return password_hasher.verify(plain_password, password_hash)


def create_access_token(
    user_id: uuid.UUID,
    expires_minutes: int | None = None,
    scope: str = "api",
    jti: uuid.UUID | None = None,
) -> str:
    """Create a signed JWT access token for the given user ID."""
    now = datetime.now(timezone.utc)
    ttl = expires_minutes if expires_minutes is not None else settings.JWT_EXPIRE_MINUTES
    payload: dict = {
        "sub": str(user_id),
        "scope": scope,
        "iat": now,
        "exp": now + timedelta(minutes=ttl),
    }
    if jti is not None:
        payload["jti"] = str(jti)
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_token_payload(token: str) -> dict:
    """Decode and validate a JWT token, returning its raw claims."""
    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired authentication token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
        if not payload.get("sub"):
            raise credentials_error
        return payload
    except jwt.InvalidTokenError as exc:
        raise credentials_error from exc


def decode_access_token(token: str) -> uuid.UUID:
    """Decode and validate a JWT access token, returning the user UUID."""
    payload = decode_token_payload(token)
    try:
        return uuid.UUID(payload["sub"])
    except (ValueError, KeyError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


async def get_user_by_email(db: AsyncSession, email: str) -> User | None:
    """Fetch a user by normalized email address."""
    stmt = select(User).where(User.email == email.strip().lower())
    result = await db.execute(stmt)
    return result.scalar_one_or_none()


async def get_user_by_id(db: AsyncSession, user_id: uuid.UUID) -> User | None:
    """Fetch a user by primary key UUID."""
    stmt = select(User).where(User.id == user_id)
    result = await db.execute(stmt)
    return result.scalar_one_or_none()


async def signup_user(db: AsyncSession, payload: SignupRequest) -> User:
    """Register a new user account, raising 409 if the email already exists."""
    existing = await get_user_by_email(db, str(payload.email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        )

    user = User(
        email=str(payload.email),
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        city=payload.city.strip() or "Bengaluru",
        address=payload.address.strip(),
        lat=payload.lat,
        lng=payload.lng,
        diet=payload.diet,
        allergens=payload.allergens,
        default_budget=payload.default_budget,
    )
    db.add(user)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        ) from exc
    await db.refresh(user)
    return user


async def authenticate_user(db: AsyncSession, email: str, password: str) -> User:
    """Authenticate a user by email and password, raising 401 on failure."""
    user = await get_user_by_email(db, email)
    if user is None or not verify_password(password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


async def update_user_profile(
    db: AsyncSession, user: User, payload: ProfileUpdateRequest
) -> User:
    """Apply partial profile updates to an authenticated user."""
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if isinstance(value, str):
            value = value.strip()
        setattr(user, field, value)

    await db.commit()
    await db.refresh(user)
    return user
