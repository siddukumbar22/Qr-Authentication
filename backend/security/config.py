"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import List
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central configuration for the QR & OTP E-Authentication backend."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "AegisQR E-Authentication"
    APP_ENV: str = "development"  # development | test | production
    DEBUG: bool = False

    # Database (PostgreSQL in production; SQLite supported for isolated test/local demo when configured)
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/qr_auth_db"

    # Cryptographic secrets (must be overridden in production via env vars)
    SECRET_KEY: str = Field(
        default="dev-only-change-this-secret-key-before-production-32bytes",
        min_length=32,
    )

    # CORS / Frontend
    FRONTEND_URL: str = "http://localhost:5173"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Cookies & Sessions
    SESSION_EXPIRE_HOURS: int = 24
    PENDING_TX_EXPIRE_SECONDS: int = 600
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"
    COOKIE_DOMAIN: str | None = None

    # QR Challenge settings
    QR_EXPIRE_SECONDS: int = 120

    # OTP settings
    OTP_EXPIRE_SECONDS: int = 300
    OTP_MAX_ATTEMPTS: int = 5
    OTP_RESEND_COOLDOWN_SECONDS: int = 30

    # SMTP Configuration
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = "no-reply@aegisqr.local"
    SMTP_USE_TLS: bool = True
    EMAIL_DEV_MODE: bool = True

    # Rate Limiting
    RATE_LIMIT_ENABLED: bool = True

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.APP_ENV.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.is_production and "dev-only-change-this" in settings.SECRET_KEY:
        raise RuntimeError("SECRET_KEY must be set to a strong random value in production.")
    return settings
