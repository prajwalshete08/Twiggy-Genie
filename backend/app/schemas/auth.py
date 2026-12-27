from datetime import datetime
import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.db.models import DietType


def normalize_allergens(values: list[str]) -> list[str]:
    """Strip, lowercase, and deduplicate allergen names while preserving order."""
    seen: set[str] = set()
    normalized: list[str] = []
    for item in values:
        cleaned = item.strip().lower()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            normalized.append(cleaned)
    return normalized


class SignupRequest(BaseModel):
    """Payload for registering a new user account."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(default="", max_length=120)
    city: str = Field(default="Bengaluru", max_length=80)
    address: str = Field(default="", max_length=500)
    lat: float | None = None
    lng: float | None = None
    diet: DietType = DietType.VEG
    allergens: list[str] = Field(default_factory=list)
    default_budget: int = Field(default=500, ge=50, le=50000)

    @field_validator("diet", mode="before")
    @classmethod
    def normalize_diet(cls, value: str | DietType) -> str | DietType:
        if isinstance(value, str) and value.strip().lower() == "nonveg":
            return DietType.NON_VEG
        return value

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()

    @field_validator("allergens")
    @classmethod
    def clean_allergens(cls, value: list[str]) -> list[str]:
        return normalize_allergens(value)


class LoginRequest(BaseModel):
    """Payload for logging in with email and password."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class UserProfile(BaseModel):
    """Public user profile returned by auth and profile endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    full_name: str
    city: str
    address: str
    lat: float | None = None
    lng: float | None = None
    diet: DietType
    allergens: list[str]
    default_budget: int
    created_at: datetime


class ProfileUpdateRequest(BaseModel):
    """Partial update payload for user profile preferences."""

    full_name: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=80)
    address: str | None = Field(default=None, max_length=500)
    lat: float | None = None
    lng: float | None = None
    diet: DietType | None = None
    allergens: list[str] | None = None
    default_budget: int | None = Field(default=None, ge=50, le=50000)

    @field_validator("diet", mode="before")
    @classmethod
    def normalize_diet(cls, value: str | DietType | None) -> str | DietType | None:
        if isinstance(value, str) and value.strip().lower() == "nonveg":
            return DietType.NON_VEG
        return value

    @field_validator("allergens")
    @classmethod
    def clean_allergens(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return normalize_allergens(value)


class TokenResponse(BaseModel):
    """Bearer access token response bundled with the user's profile."""

    access_token: str
    token_type: str = "bearer"
    user: UserProfile


class McpOtpRequest(BaseModel):
    """Payload to request a Gmail OTP for generating an MCP Bearer token."""

    email: EmailStr

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class McpOtpRequestResponse(BaseModel):
    """Response after issuing an MCP OTP."""

    message: str
    email: EmailStr
    expires_in_seconds: int
    delivery: str
    dev_otp: str | None = None


class McpOtpVerifyRequest(BaseModel):
    """Payload to verify a 6-digit OTP and receive an MCP Bearer token."""

    email: EmailStr
    otp: str = Field(min_length=6, max_length=6)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()

    @field_validator("otp")
    @classmethod
    def strip_otp(cls, value: str) -> str:
        return value.strip()


class McpTokenOut(BaseModel):
    """Metadata for an issued MCP connector token."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    label: str
    expires_at: datetime
    last_used_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime
