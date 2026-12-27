import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.models import User
from app.db.session import get_db
from app.schemas.auth import (
    LoginRequest,
    McpOtpRequest,
    McpOtpRequestResponse,
    McpOtpVerifyRequest,
    McpTokenOut,
    SignupRequest,
    TokenResponse,
    UserProfile,
)
from app.services.auth import authenticate_user, create_access_token, signup_user
from app.services.mcp_auth import (
    list_mcp_tokens,
    request_mcp_otp,
    revoke_mcp_token,
    verify_mcp_otp,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def signup(
    payload: SignupRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Register a new user and return an access token with their profile."""
    user = await signup_user(db, payload)
    token = create_access_token(user.id)
    return TokenResponse(
        access_token=token,
        user=UserProfile.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Authenticate an existing user and return an access token."""
    user = await authenticate_user(db, str(payload.email), payload.password)
    token = create_access_token(user.id)
    return TokenResponse(
        access_token=token,
        user=UserProfile.model_validate(user),
    )


@router.get("/me", response_model=UserProfile)
async def me(current_user: User = Depends(get_current_user)) -> UserProfile:
    """Return the currently authenticated user's profile."""
    return UserProfile.model_validate(current_user)


@router.post("/mcp-otp/request", response_model=McpOtpRequestResponse)
async def mcp_otp_request(
    payload: McpOtpRequest,
    db: AsyncSession = Depends(get_db),
) -> McpOtpRequestResponse:
    """Send a 6-digit Gmail OTP so the user can generate an MCP Bearer token."""
    return await request_mcp_otp(db, str(payload.email))


@router.post("/mcp-otp/verify", response_model=TokenResponse)
async def mcp_otp_verify(
    payload: McpOtpVerifyRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Verify the Gmail OTP and issue a Bearer JWT for MCP connectors."""
    return await verify_mcp_otp(db, str(payload.email), payload.otp)


@router.get("/mcp-tokens", response_model=list[McpTokenOut])
async def get_mcp_tokens(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[McpTokenOut]:
    """List the authenticated user's MCP connector tokens."""
    return await list_mcp_tokens(db, current_user)


@router.delete("/mcp-tokens/{token_id}", response_model=McpTokenOut)
async def delete_mcp_token(
    token_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> McpTokenOut:
    """Revoke an MCP connector token so it can no longer connect."""
    return await revoke_mcp_token(db, current_user, token_id)
