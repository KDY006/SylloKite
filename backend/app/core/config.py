from __future__ import annotations

from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    port: int = 8000
    cors_origins: str = "http://localhost:3000,https://syllokite.xyz"
    trusted_proxy_count: int = 1

    gemini_api_key: str = ""
    gemini_model_fast: str = "gemini-3.5-flash-lite"
    gemini_model_fallback: str = "gemini-3.1-flash-lite"
    ai_quota_rpd_limit: int = 500
    ai_quota_rpm_limit: int = 15

    supabase_url: str = ""
    supabase_service_role_key: str = ""
    supabase_publishable_key: str = ""
    supabase_storage_bucket: str = "syllokite-pdfs"
    pdf_ticket_secret: str = ""

    max_upload_mb: int = 25
    max_pages: int = 150
    pdf_cache_max_mb: int = 50
    pdf_cache_dir: str = ""

    rate_limit_window_seconds: int = 3600
    rate_limit_chat_per_hour: int = 30
    rate_limit_pack_per_hour: int = 10
    rate_limit_insights_per_hour: int = 15

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
