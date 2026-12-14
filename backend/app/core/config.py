from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


IST_OFFSET = timedelta(hours=5, minutes=30)
IST_TZ = timezone(IST_OFFSET)


@dataclass(frozen=True)
class BackendSettings:
    demo_mode: bool = os.getenv("DEMO_MODE", "true").lower() != "false"
    live_trading_enabled: bool = os.getenv("LIVE_TRADING_ENABLED", "false").lower() == "true"
    allowed_origins: tuple[str, ...] = tuple(
        origin.strip()
        for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
        if origin.strip()
    )
    ai_base_url: str = os.getenv("AI_PROVIDER_BASE_URL", "https://api.openai.com/v1")
    ai_api_key: str = os.getenv("AI_PROVIDER_API_KEY", "")
    groww_api_key: str = os.getenv("GROWW_API_KEY", "")
    groww_access_token: str = os.getenv("GROWW_ACCESS_TOKEN", "")
    angel_api_key: str = os.getenv("ANGEL_ONE_API_KEY", "")
    angel_client_code: str = os.getenv("ANGEL_ONE_CLIENT_CODE", "")
    angel_static_ip: str = os.getenv("ANGEL_ONE_STATIC_IP", "")


def now_ist() -> datetime:
    return datetime.now(tz=IST_TZ)


def redact_secret(value: str | None) -> str:
    if not value:
        return "NOT_SET"
    if len(value) <= 6:
        return "***"
    return f"{value[:2]}***{value[-2:]}"
