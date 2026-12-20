import logging
import time
from datetime import datetime
from urllib.parse import quote

import httpx

from app.config import settings

logger = logging.getLogger(__name__)
_cached_default_seller_id: str | None = None


def _clean_supabase_url() -> str:
    return (settings.supabase_url or "").strip().rstrip("/")


def is_supabase_storage_configured() -> bool:
    url = _clean_supabase_url()
    key = (settings.supabase_service_role_key or "").strip()
    return bool(url and key and "your-project-id" not in url)


def is_supabase_publish_configured() -> bool:
    return is_supabase_storage_configured()


def is_n8n_configured() -> bool:
    return bool((settings.n8n_webhook_url or "").strip())


def is_n8n_pledge_configured() -> bool:
    return bool((settings.n8n_pledge_webhook_url or "").strip())


def normalize_whatsapp_digits(raw_phone: str | None) -> str:
    """Normalize a phone string to digits-only E.164 (prefixes 91 for 10-digit Indian numbers)."""
    digits = "".join(ch for ch in (raw_phone or "") if ch.isdigit())
    if len(digits) == 10:
        return f"91{digits}"
    if len(digits) == 11 and digits.startswith("0"):
        return f"91{digits[1:]}"
    return digits


def _supabase_headers(content_type: str = "application/json") -> dict[str, str]:
    key = settings.supabase_service_role_key.strip()
    return {
        "Authorization": f"Bearer {key}",
        "apikey": key,
        "Content-Type": content_type,
    }


def upload_image_to_supabase_storage(
    user_id: str,
    filename: str,
    raw_bytes: bytes,
    content_type: str,
) -> str | None:
    """Upload image bytes to Supabase Storage and return a public HTTPS URL, or None on skip/failure."""
    if not is_supabase_storage_configured():
        return None

    bucket = (settings.supabase_storage_bucket or "item-images").strip()
    object_path = f"{user_id}/{filename}"
    base_url = _clean_supabase_url()
    upload_url = f"{base_url}/storage/v1/object/{quote(bucket, safe='')}/{quote(object_path, safe='/')}"
    headers = _supabase_headers(content_type=content_type)
    headers["x-upsert"] = "true"
    headers["cache-control"] = "31536000"

    try:
        with httpx.Client(timeout=settings.n8n_webhook_timeout_seconds) as client:
            resp = client.post(upload_url, content=raw_bytes, headers=headers)
        if resp.status_code >= 300:
            logger.warning(
                "Supabase Storage upload failed (%s): %s", resp.status_code, resp.text[:300]
            )
            return None
        return f"{base_url}/storage/v1/object/public/{quote(bucket, safe='')}/{quote(object_path, safe='/')}"
    except Exception as exc:
        logger.warning("Supabase Storage upload error: %s", exc)
        return None


def _resolve_supabase_seller_id(explicit_seller_id: str | None = None) -> str | None:
    """Resolve a valid public.profiles UUID for Supabase sell_items inserts."""
    global _cached_default_seller_id

    candidate = (explicit_seller_id or settings.supabase_default_seller_id or "").strip()
    if candidate:
        return candidate
    if _cached_default_seller_id:
        return _cached_default_seller_id
    if not is_supabase_storage_configured():
        return None

    base_url = _clean_supabase_url()
    endpoint = f"{base_url}/rest/v1/profiles?select=id&limit=1"
    try:
        with httpx.Client(timeout=settings.n8n_webhook_timeout_seconds) as client:
            resp = client.get(endpoint, headers=_supabase_headers())
        if resp.status_code < 300:
            rows = resp.json()
            if isinstance(rows, list) and rows and rows[0].get("id"):
                _cached_default_seller_id = str(rows[0]["id"])
                return _cached_default_seller_id
        print(
            f"[n8n] Could not resolve default Supabase profile id ({resp.status_code}): {resp.text[:200]}",
            flush=True,
        )
    except Exception as exc:
        print(f"[n8n] Supabase profile lookup error: {exc}", flush=True)
    return None


def insert_sell_item_in_supabase(
    *,
    title: str,
    description: str,
    category: str,
    image_url: str,
    base_price: float,
    status: str,
    auction_ends_at: datetime,
    seller_id: str | None = None,
) -> str | None:
    """Insert a row into public.sell_items via PostgREST and return the generated Supabase UUID."""
    if not is_supabase_storage_configured():
        return None

    resolved_seller_id = _resolve_supabase_seller_id(seller_id)
    if not resolved_seller_id:
        print(
            "[n8n] Skipping public.sell_items insert: no SUPABASE_DEFAULT_SELLER_ID or public.profiles row found.",
            flush=True,
        )
        return None

    base_url = _clean_supabase_url()
    endpoint = f"{base_url}/rest/v1/sell_items"
    headers = _supabase_headers()
    headers["Prefer"] = "return=representation"

    payload = {
        "seller_id": resolved_seller_id,
        "title": title,
        "description": description,
        "category": category,
        "image_url": image_url,
        "base_price": round(base_price, 2),
        "status": status,
        "auction_ends_at": auction_ends_at.isoformat(),
        "whatsapp_notified": False,
    }

    try:
        with httpx.Client(timeout=settings.n8n_webhook_timeout_seconds) as client:
            resp = client.post(endpoint, json=payload, headers=headers)
        if resp.status_code >= 300:
            print(
                f"[n8n] Supabase sell_items insert failed ({resp.status_code}): {resp.text[:300]}",
                flush=True,
            )
            return None

        rows = resp.json()
        if isinstance(rows, list) and rows and rows[0].get("id"):
            return str(rows[0]["id"])
        print(f"[n8n] Supabase sell_items insert returned no id: {resp.text[:300]}", flush=True)
        return None
    except Exception as exc:
        print(f"[n8n] Supabase sell_items insert error: {exc}", flush=True)
        return None


def map_listing_type_for_n8n(listing_type: str) -> str:
    """Map backend listing_type/status to the payload type expected by the n8n workflow."""
    return "auction" if listing_type == "auction" else "listing"


def _build_n8n_headers() -> dict[str, str] | None:
    headers = {"Content-Type": "application/json"}
    header_name = (settings.n8n_webhook_header_name or "").strip()
    header_secret = (settings.n8n_webhook_secret or "").strip()
    if header_name and header_secret:
        if any(ch.isspace() for ch in header_name):
            print(
                f"[n8n] Invalid N8N_WEBHOOK_HEADER_NAME '{header_name}': header names cannot contain whitespace.",
                flush=True,
            )
            return None
        headers[header_name] = header_secret
    return headers


def _post_n8n_webhook(webhook_url: str, payload: dict, label: str) -> bool:
    """POST payload to an n8n webhook with bounded retries for transient network or 5xx/429 errors."""
    clean_url = (webhook_url or "").strip()
    if not clean_url:
        print(f"[n8n] Skipping {label}: webhook URL is not configured.", flush=True)
        return False

    headers = _build_n8n_headers()
    if headers is None:
        return False

    max_attempts = 3
    for attempt in range(1, max_attempts + 1):
        try:
            with httpx.Client(timeout=settings.n8n_webhook_timeout_seconds) as client:
                resp = client.post(clean_url, json=payload, headers=headers)
            if resp.status_code < 300:
                print(f"[n8n] {label} triggered ({resp.status_code})", flush=True)
                return True
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_attempts:
                print(
                    f"[n8n] {label} returned {resp.status_code} (attempt {attempt}/{max_attempts}); retrying...",
                    flush=True,
                )
                time.sleep(float(attempt))
                continue
            print(
                f"[n8n] {label} returned {resp.status_code}: {resp.text[:300]}",
                flush=True,
            )
            return False
        except Exception as exc:
            if attempt < max_attempts:
                print(
                    f"[n8n] {label} error on attempt {attempt}/{max_attempts}: {exc}; retrying...",
                    flush=True,
                )
                time.sleep(float(attempt))
                continue
            print(f"[n8n] {label} request failed: {exc}", flush=True)
            return False
    return False


def trigger_n8n_published_webhook(listing_type: str, item_id: str) -> bool:
    """POST {'type': 'auction' | 'listing', 'id': '<uuid>'} to n8n after publication."""
    payload = {
        "type": map_listing_type_for_n8n(listing_type),
        "id": item_id,
    }
    return _post_n8n_webhook(
        settings.n8n_webhook_url,
        payload,
        f"published webhook ({payload['type']} {item_id})",
    )


def trigger_n8n_pledge_webhook(payload: dict) -> bool:
    """POST business-request pledge details to the second n8n WhatsApp workflow."""
    pledge_id = payload.get("pledge_id", "unknown")
    return _post_n8n_webhook(
        settings.n8n_pledge_webhook_url,
        payload,
        f"pledge webhook ({pledge_id})",
    )
