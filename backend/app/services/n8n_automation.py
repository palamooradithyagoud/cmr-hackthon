import logging
from datetime import datetime
from urllib.parse import quote

import httpx

from app.config import settings

logger = logging.getLogger(__name__)


def _clean_supabase_url() -> str:
    return (settings.supabase_url or "").strip().rstrip("/")


def is_supabase_storage_configured() -> bool:
    url = _clean_supabase_url()
    key = (settings.supabase_service_role_key or "").strip()
    return bool(url and key and "your-project-id" not in url)


def is_supabase_publish_configured() -> bool:
    return is_supabase_storage_configured() and bool(
        (settings.supabase_default_seller_id or "").strip()
    )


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

    resolved_seller_id = (seller_id or settings.supabase_default_seller_id or "").strip()
    if not resolved_seller_id:
        logger.info(
            "Skipping public.sell_items insert: SUPABASE_DEFAULT_SELLER_ID is not configured."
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
            logger.warning(
                "Supabase sell_items insert failed (%s): %s", resp.status_code, resp.text[:300]
            )
            return None

        rows = resp.json()
        if isinstance(rows, list) and rows and rows[0].get("id"):
            return str(rows[0]["id"])
        logger.warning("Supabase sell_items insert returned no id: %s", resp.text[:300])
        return None
    except Exception as exc:
        logger.warning("Supabase sell_items insert error: %s", exc)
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
            logger.warning(
                "Invalid N8N_WEBHOOK_HEADER_NAME '%s': HTTP header names cannot contain whitespace.",
                header_name,
            )
            return None
        headers[header_name] = header_secret
    return headers


def trigger_n8n_published_webhook(listing_type: str, item_id: str) -> bool:
    """POST {'type': 'auction' | 'listing', 'id': '<uuid>'} to n8n after publication."""
    webhook_url = (settings.n8n_webhook_url or "").strip()
    if not webhook_url:
        logger.info("Skipping n8n webhook: N8N_WEBHOOK_URL is not configured.")
        return False

    headers = _build_n8n_headers()
    if headers is None:
        return False

    payload = {
        "type": map_listing_type_for_n8n(listing_type),
        "id": item_id,
    }

    try:
        with httpx.Client(timeout=settings.n8n_webhook_timeout_seconds) as client:
            resp = client.post(webhook_url, json=payload, headers=headers)
        if resp.status_code >= 300:
            print(
                f"[n8n-publish] FAILED ({resp.status_code}) for {payload['type']} {item_id}: {resp.text[:300]}",
                flush=True,
            )
            logger.warning(
                "n8n webhook returned %s for item %s: %s",
                resp.status_code,
                item_id,
                resp.text[:300],
            )
            return False
        print(
            f"[n8n-publish] OK ({resp.status_code}) for {payload['type']} {item_id}",
            flush=True,
        )
        logger.info(
            "n8n webhook triggered (%s) for %s item %s",
            resp.status_code,
            payload["type"],
            item_id,
        )
        return True
    except Exception as exc:
        print(f"[n8n-publish] ERROR for {item_id}: {exc}", flush=True)
        logger.warning("n8n webhook request failed for item %s: %s", item_id, exc)
        return False


def trigger_n8n_pledge_webhook(payload: dict) -> bool:
    """POST business-request pledge details to the second n8n WhatsApp workflow."""
    webhook_url = (settings.n8n_pledge_webhook_url or "").strip()
    if not webhook_url:
        logger.info("Skipping n8n pledge webhook: N8N_PLEDGE_WEBHOOK_URL is not configured.")
        return False

    headers = _build_n8n_headers()
    if headers is None:
        return False

    pledge_id = payload.get("pledge_id", "unknown")
    try:
        with httpx.Client(timeout=settings.n8n_webhook_timeout_seconds) as client:
            resp = client.post(webhook_url, json=payload, headers=headers)
        if resp.status_code >= 300:
            print(
                f"[n8n-pledge] FAILED ({resp.status_code}) for pledge {pledge_id}: {resp.text[:300]}",
                flush=True,
            )
            logger.warning(
                "n8n pledge webhook returned %s for pledge %s: %s",
                resp.status_code,
                pledge_id,
                resp.text[:300],
            )
            return False
        print(
            f"[n8n-pledge] OK ({resp.status_code}) for pledge {pledge_id} -> {payload.get('business_whatsapp')}",
            flush=True,
        )
        logger.info(
            "n8n pledge webhook triggered (%s) for pledge %s",
            resp.status_code,
            pledge_id,
        )
        return True
    except Exception as exc:
        print(f"[n8n-pledge] ERROR for pledge {pledge_id}: {exc}", flush=True)
        logger.warning("n8n pledge webhook request failed for pledge %s: %s", pledge_id, exc)
        return False
