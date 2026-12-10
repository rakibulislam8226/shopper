"""Typed application settings.

Loaded and validated once at import time via ``pydantic-settings``. Missing or
invalid environment variables raise ``ValidationError`` immediately, so the app
fails fast instead of limping into a broken runtime state.

Connection strings for Postgres and Redis are never stored as single values in
the environment — they are assembled here, in memory, from the individual
fields (host/port/db/user/password).
"""

from __future__ import annotations

from functools import cached_property
from typing import Literal
from urllib.parse import quote

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ---- App ----
    app_env: Literal["development", "test", "production"] = "development"
    api_port: int = 8000
    api_base_url: str
    web_base_url: str
    enable_docs: bool = True
    cors_allowed_origins: str = "http://localhost:5173"
    # Reverse proxies / load balancers allowed to set X-Forwarded-For/-Proto:
    # comma-separated IPs or CIDRs, or "*" when the app is reachable only
    # through the proxy. Empty: forwarded headers are ignored.
    trusted_proxies: str = ""

    # ---- Database (Postgres) — individual fields, source of truth ----
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_db: str
    postgres_user: str
    postgres_password: str
    # Per worker process: workers x (pool + overflow) must stay below the
    # server's max_connections. Timeouts keep one slow query or a stuck
    # transaction from holding a connection (and its row locks) forever.
    db_pool_size: int = Field(default=10, gt=0)
    db_max_overflow: int = Field(default=10, ge=0)
    db_pool_timeout_seconds: int = Field(default=10, gt=0)
    db_statement_timeout_ms: int = Field(default=15_000, gt=0)
    db_idle_in_transaction_timeout_ms: int = Field(default=30_000, gt=0)

    # ---- Redis — individual fields, source of truth ----
    redis_host: str = "localhost"
    redis_port: int = 6379
    redis_password: str = ""
    redis_db: int = 0

    # ---- Auth ----
    # Secrets must differ: signing access and refresh tokens with separate keys
    # means a leaked access secret cannot be used to mint refresh tokens.
    jwt_access_secret: str
    jwt_refresh_secret: str
    # Lifetimes are environment-driven. The defaults below apply only when the
    # variable is absent — whatever .env sets always wins.
    # Both lifetimes are expressed in days, so the two knobs read on the same
    # scale and cannot be misread for one another.
    jwt_access_expires_days: int = Field(default=1, gt=0)
    jwt_refresh_expires_days: int = Field(default=10, gt=0)

    # ---- Media storage ----
    media_storage_driver: Literal["local", "s3"] = "local"
    media_local_upload_dir: str = "./media"
    media_local_base_url: str = "http://localhost:8000/media"
    aws_s3_bucket: str = ""
    aws_s3_region: str = ""
    aws_access_key_id: str = ""
    aws_secret_access_key: str = ""
    aws_s3_base_url: str = ""

    # ---- OTP (password reset) ----
    # Dev/staging convenience: every OTP is the fixed code below instead of a
    # random one, and no SMS is sent — no SMS provider credentials are needed.
    # Must be false in production.
    use_fixed_otp: bool = True
    fixed_otp: str = "1234"
    otp_length: int = Field(default=4, ge=4, le=8)
    otp_ttl_seconds: int = Field(default=120, gt=0)

    # ---- Rate limiting (wired in later phases) ----
    rate_limit_times: int = 20
    rate_limit_seconds: int = 60

    # ---- Logging ----
    log_level: str = Field(default="info")

    @cached_property
    def trusted_proxy_list(self) -> list[str]:
        return [host.strip() for host in self.trusted_proxies.split(",") if host.strip()]

    @cached_property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_allowed_origins.split(",") if origin.strip()]

    @cached_property
    def database_url(self) -> str:
        """Async SQLAlchemy URL (asyncpg driver), assembled in memory."""
        user = quote(self.postgres_user, safe="")
        password = quote(self.postgres_password, safe="")
        return (
            f"postgresql+asyncpg://{user}:{password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @cached_property
    def redis_url(self) -> str:
        """Redis URL assembled in memory from the individual fields."""
        auth = f":{quote(self.redis_password, safe='')}@" if self.redis_password else ""
        return f"redis://{auth}{self.redis_host}:{self.redis_port}/{self.redis_db}"

    @model_validator(mode="after")
    def _production_guards(self) -> Settings:
        """Refuse to boot production with development-only settings."""
        if self.app_env != "production":
            return self
        problems = []
        if self.use_fixed_otp:
            problems.append("USE_FIXED_OTP must be false (anyone could reset any password)")
        if self.jwt_access_secret == self.jwt_refresh_secret:
            problems.append("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ")
        for name in ("jwt_access_secret", "jwt_refresh_secret"):
            value = getattr(self, name)
            if len(value) < 32 or "changeme" in value:
                problems.append(f"{name.upper()} must be a random value of 32+ characters")
        for name in ("api_base_url", "web_base_url", "media_local_base_url"):
            if "localhost" in getattr(self, name) or "127.0.0.1" in getattr(self, name):
                problems.append(f"{name.upper()} still points at localhost")
        if problems:
            raise ValueError("Unsafe production settings: " + "; ".join(problems))
        return self

    @property
    def docs_url(self) -> str | None:
        return "/docs" if self.enable_docs else None

    @property
    def redoc_url(self) -> str | None:
        return "/redoc" if self.enable_docs else None

    @property
    def openapi_url(self) -> str | None:
        return "/openapi.json" if self.enable_docs else None


settings = Settings()
"""Process-wide settings singleton (values come from the environment). Import
this, not the class."""
