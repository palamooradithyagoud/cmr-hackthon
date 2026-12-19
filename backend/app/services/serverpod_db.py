from __future__ import annotations

import re
import threading
import time
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

from app.config import settings

_engine_lock = threading.Lock()
_serverpod_engine: Engine | None = None
_cached_url: str = ""


def scrub_db_error(raw: object) -> str:
    """Strip passwords and credentials from database error strings."""
    msg = str(raw or "")
    return re.sub(r"://([^:/@\s]+):([^/@\s]+)@", r"://\1:***@", msg)


def normalize_serverpod_db_url(raw_url: str) -> str:
    """Convert postgresql:// URL into a psycopg3 SQLAlchemy URI with SSL for cloud hosts."""
    trimmed = (raw_url or "").strip()
    if not trimmed:
        return ""
    if trimmed.startswith("postgres://"):
        trimmed = "postgresql://" + trimmed[len("postgres://") :]
    if trimmed.startswith("postgresql://"):
        trimmed = trimmed.replace("postgresql://", "postgresql+psycopg://", 1)

    parsed = urlsplit(trimmed)
    hostname = (parsed.hostname or "").lower()
    is_local = hostname in ("localhost", "127.0.0.1", "::1")
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    if not is_local and "sslmode" not in query_params:
        query_params["sslmode"] = "require"

    return urlunsplit(
        (
            parsed.scheme,
            parsed.netloc,
            parsed.path,
            urlencode(query_params),
            parsed.fragment,
        )
    )


def is_serverpod_configured() -> bool:
    return bool(settings.serverpod_sync_enabled and (settings.serverpod_database_url or "").strip())


def get_serverpod_engine() -> Engine | None:
    """Return an isolated SQLAlchemy Engine for Serverpod Cloud Postgres, or None if disabled."""
    global _serverpod_engine, _cached_url

    if not is_serverpod_configured():
        return None

    normalized = normalize_serverpod_db_url(settings.serverpod_database_url)
    if not normalized:
        return None

    with _engine_lock:
        if _serverpod_engine is not None and _cached_url == normalized:
            return _serverpod_engine

        if _serverpod_engine is not None:
            try:
                _serverpod_engine.dispose()
            except Exception:
                pass
            _serverpod_engine = None

        _serverpod_engine = create_engine(
            normalized,
            connect_args={"connect_timeout": 5},
            pool_pre_ping=True,
            pool_size=3,
            max_overflow=2,
            pool_recycle=300,
        )
        _cached_url = normalized
        return _serverpod_engine


def check_serverpod_connection() -> dict[str, object]:
    """Safely check secondary Serverpod PostgreSQL connectivity without leaking credentials."""
    if not is_serverpod_configured():
        return {
            "configured": False,
            "connected": False,
            "latency_ms": None,
            "error": "SERVERPOD_DATABASE_URL is not configured",
        }

    start = time.monotonic()
    try:
        engine = get_serverpod_engine()
        if engine is None:
            return {
                "configured": False,
                "connected": False,
                "latency_ms": None,
                "error": "SERVERPOD_DATABASE_URL is invalid or disabled",
            }
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            tables_ready = bool(
                conn.execute(
                    text("SELECT to_regclass('public.angadi_product_listings')")
                ).scalar()
                and conn.execute(
                    text("SELECT to_regclass('public.angadi_auction_records')")
                ).scalar()
            )
        latency_ms = round((time.monotonic() - start) * 1000, 1)
        return {
            "configured": True,
            "connected": True,
            "tables_ready": tables_ready,
            "latency_ms": latency_ms,
            "error": None,
        }
    except Exception as exc:
        return {
            "configured": True,
            "connected": False,
            "tables_ready": False,
            "latency_ms": None,
            "error": scrub_db_error(exc),
        }


def dispose_serverpod_engine() -> None:
    global _serverpod_engine, _cached_url
    with _engine_lock:
        if _serverpod_engine is not None:
            try:
                _serverpod_engine.dispose()
            except Exception:
                pass
            _serverpod_engine = None
            _cached_url = ""
