import asyncio
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import hashlib
import hmac
import logging
import secrets
import smtplib

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.models import McpOtpCode
from app.schemas.auth import McpOtpRequestResponse, TokenResponse, UserProfile
from app.services.auth import create_access_token, get_user_by_email, get_user_by_id

logger = logging.getLogger(__name__)


def _hash_otp(email: str, otp: str) -> str:
    """Compute a SHA-256 digest binding the OTP to the normalized email."""
    payload = f"{email.strip().lower()}:{otp.strip()}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def _send_gmail_sync(to_email: str, otp: str, ttl_minutes: int) -> None:
    """Send a 6-digit MCP verification OTP over Gmail SMTP."""
    sender = settings.SMTP_FROM_EMAIL.strip() or settings.SMTP_USER.strip()
    msg = EmailMessage()
    msg["Subject"] = "Twiggy Genie — Your MCP Connector Verification Code"
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(
        f"Your Twiggy Genie MCP verification code is: {otp}\n\n"
        f"It expires in {ttl_minutes} minutes.\n"
        "Enter this code in Twiggy Genie to generate your Bearer token for Claude, Cursor, or MCP Inspector."
    )

    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
        server.starttls()
        server.login(settings.SMTP_USER.strip(), settings.SMTP_APP_PASSWORD)
        server.send_message(msg)


async def send_otp_email(to_email: str, otp: str, ttl_minutes: int) -> bool:
    """Send the OTP via Gmail SMTP if configured, otherwise log it for local dev."""
    if not (settings.SMTP_USER.strip() and settings.SMTP_APP_PASSWORD):
        logger.warning(
            "SMTP_USER / SMTP_APP_PASSWORD not set; MCP OTP for %s is %s (dev fallback)",
            to_email,
            otp,
        )
        return False

    try:
        await asyncio.to_thread(_send_gmail_sync, to_email, otp, ttl_minutes)
        return True
    except Exception as exc:  # pragma: no cover - network/SMTP failure
        logger.exception("Failed to send MCP OTP email to %s: %s", to_email, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to send OTP email via Gmail SMTP. Check SMTP_USER and SMTP_APP_PASSWORD.",
        ) from exc


async def request_mcp_otp(db: AsyncSession, email: str) -> McpOtpRequestResponse:
    """Create and email a 6-digit OTP so the user can mint an MCP Bearer token."""
    normalized_email = email.strip().lower()
    user = await get_user_by_email(db, normalized_email)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found with this email. Please sign up first.",
        )

    otp = f"{secrets.randbelow(1_000_000):06d}"
    ttl_minutes = settings.MCP_OTP_EXPIRE_MINUTES
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=ttl_minutes)

    record = McpOtpCode(
        user_id=user.id,
        email=user.email,
        otp_hash=_hash_otp(user.email, otp),
        expires_at=expires_at,
    )
    db.add(record)
    await db.commit()

    sent = await send_otp_email(user.email, otp, ttl_minutes)
    return McpOtpRequestResponse(
        message=(
            f"Verification code sent to {user.email}."
            if sent
            else f"Gmail SMTP is not configured locally; use dev OTP for {user.email}."
        ),
        email=user.email,
        expires_in_seconds=ttl_minutes * 60,
        delivery="email" if sent else "dev_fallback",
        dev_otp=None if sent else otp,
    )


async def verify_mcp_otp(db: AsyncSession, email: str, otp: str) -> TokenResponse:
    """Verify the 6-digit OTP and issue a Bearer JWT for MCP connectors."""
    normalized_email = email.strip().lower()
    stmt = (
        select(McpOtpCode)
        .where(McpOtpCode.email == normalized_email, McpOtpCode.used_at.is_(None))
        .order_by(McpOtpCode.created_at.desc())
    )
    record = (await db.execute(stmt)).scalars().first()
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active OTP found for this email. Request a new code.",
        )

    now = datetime.now(timezone.utc)
    expires_at = (
        record.expires_at.replace(tzinfo=timezone.utc)
        if record.expires_at.tzinfo is None
        else record.expires_at
    )
    if expires_at < now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP has expired. Request a new code.",
        )

    expected_hash = _hash_otp(normalized_email, otp)
    if not hmac.compare_digest(record.otp_hash, expected_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid OTP code.",
        )

    user = await get_user_by_id(db, record.user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )

    record.used_at = now
    await db.commit()

    token = create_access_token(user.id, expires_minutes=settings.MCP_TOKEN_EXPIRE_MINUTES)
    return TokenResponse(
        access_token=token,
        user=UserProfile.model_validate(user),
    )
