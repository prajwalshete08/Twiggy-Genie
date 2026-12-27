from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration loaded from environment variables or .env."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "Twiggy Genie"
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/twiggy_genie"
    JWT_SECRET: str = "dev-secret-change-in-production-min-32-chars"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60 * 24
    MCP_OTP_EXPIRE_MINUTES: int = 10
    MCP_OTP_MAX_ATTEMPTS: int = 5
    MCP_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7
    ALLOW_QUERY_TOKEN: bool = False
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_APP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    ORDER_SIM_STEP_SECONDS: float = 4.0
    CORS_ORIGINS: list[str] = ["http://localhost:5173"]


settings = Settings()
