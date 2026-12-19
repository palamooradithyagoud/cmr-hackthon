from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

from app.config import settings
from app.services.n8n_automation import (
    insert_sell_item_in_supabase,
    map_listing_type_for_n8n,
    normalize_whatsapp_digits,
    trigger_n8n_pledge_webhook,
    trigger_n8n_published_webhook,
    upload_image_to_supabase_storage,
)


def _mock_response(status_code: int, json_data=None, text: str = "ok") -> MagicMock:
    resp = MagicMock()
    resp.status_code = status_code
    resp.text = text
    resp.json.return_value = json_data
    return resp


def test_map_listing_type_for_n8n():
    assert map_listing_type_for_n8n("auction") == "auction"
    assert map_listing_type_for_n8n("direct_sale") == "listing"


def test_upload_image_returns_public_https_url(monkeypatch):
    monkeypatch.setattr(settings, "supabase_url", "https://abcxyz.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", "test-service-key")
    monkeypatch.setattr(settings, "supabase_storage_bucket", "item-images")

    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = _mock_response(200, {"Key": "item-images/u1/pic.png"})

    with patch("app.services.n8n_automation.httpx.Client", return_value=mock_client):
        url = upload_image_to_supabase_storage("u1", "pic.png", b"imgbytes", "image/png")

    assert url == "https://abcxyz.supabase.co/storage/v1/object/public/item-images/u1/pic.png"
    called_url = mock_client.post.call_args.args[0]
    assert called_url == "https://abcxyz.supabase.co/storage/v1/object/item-images/u1/pic.png"


def test_insert_sell_item_returns_supabase_uuid(monkeypatch):
    monkeypatch.setattr(settings, "supabase_url", "https://abcxyz.supabase.co")
    monkeypatch.setattr(settings, "supabase_service_role_key", "test-service-key")
    monkeypatch.setattr(
        settings, "supabase_default_seller_id", "11111111-1111-1111-1111-111111111111"
    )

    expected_uuid = "22222222-2222-2222-2222-222222222222"
    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = _mock_response(201, [{"id": expected_uuid}])

    with patch("app.services.n8n_automation.httpx.Client", return_value=mock_client):
        created_id = insert_sell_item_in_supabase(
            title="Copper Scrap",
            description="Clean copper wire bundle",
            category="Metal",
            image_url="https://abcxyz.supabase.co/storage/v1/object/public/item-images/u1/pic.png",
            base_price=1250.5,
            status="direct_sale",
            auction_ends_at=datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc),
        )

    assert created_id == expected_uuid
    sent_json = mock_client.post.call_args.kwargs["json"]
    assert sent_json["seller_id"] == "11111111-1111-1111-1111-111111111111"
    assert sent_json["status"] == "direct_sale"
    assert sent_json["whatsapp_notified"] is False


def test_trigger_n8n_webhook_sends_header_and_expected_payload(monkeypatch):
    monkeypatch.setattr(
        settings,
        "n8n_webhook_url",
        "https://cmrproject.app.n8n.cloud/webhook/waste-marketplace-published",
    )
    monkeypatch.setattr(settings, "n8n_webhook_header_name", "X-Webhook-Secret")
    monkeypatch.setattr(settings, "n8n_webhook_secret", "super-secret")

    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = _mock_response(200, {"ok": True})

    item_uuid = "33333333-3333-3333-3333-333333333333"
    with patch("app.services.n8n_automation.httpx.Client", return_value=mock_client):
        ok = trigger_n8n_published_webhook("direct_sale", item_uuid)

    assert ok is True
    assert mock_client.post.call_args.kwargs["json"] == {"type": "listing", "id": item_uuid}
    assert mock_client.post.call_args.kwargs["headers"]["X-Webhook-Secret"] == "super-secret"


def test_trigger_n8n_webhook_rejects_header_name_with_spaces(monkeypatch):
    monkeypatch.setattr(
        settings,
        "n8n_webhook_url",
        "https://cmrproject.app.n8n.cloud/webhook/waste-marketplace-published",
    )
    monkeypatch.setattr(settings, "n8n_webhook_header_name", "secret key")
    monkeypatch.setattr(settings, "n8n_webhook_secret", "super-secret")

    assert trigger_n8n_published_webhook("auction", "44444444-4444-4444-4444-444444444444") is False


def test_unconfigured_env_skips_safely(monkeypatch):
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_service_role_key", "")
    monkeypatch.setattr(settings, "n8n_webhook_url", "")

    assert upload_image_to_supabase_storage("u1", "a.png", b"1", "image/png") is None
    assert (
        insert_sell_item_in_supabase(
            title="Test",
            description="Test item",
            category="General",
            image_url="http://127.0.0.1:8000/uploads/u1/a.png",
            base_price=100,
            status="auction",
            auction_ends_at=datetime.now(timezone.utc),
        )
        is None
    )
    assert trigger_n8n_published_webhook("auction", "55555555-5555-5555-5555-555555555555") is False


def test_normalize_whatsapp_digits():
    assert normalize_whatsapp_digits("9876543210") == "919876543210"
    assert normalize_whatsapp_digits("09876543210") == "919876543210"
    assert normalize_whatsapp_digits("+91 91234 56789") == "919123456789"
    assert normalize_whatsapp_digits("") == ""


def test_trigger_n8n_pledge_webhook_sends_real_seller_and_business_details(monkeypatch):
    monkeypatch.setattr(
        settings,
        "n8n_pledge_webhook_url",
        "https://cmrproject.app.n8n.cloud/webhook/business-request-pledge",
    )
    monkeypatch.setattr(settings, "n8n_webhook_header_name", "x-webhook-secret")
    monkeypatch.setattr(settings, "n8n_webhook_secret", "shared-secret")

    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = _mock_response(200, {"message": "Workflow was started"})

    payload = {
        "event": "business_request_pledge",
        "pledge_id": "66666666-6666-6666-6666-666666666666",
        "announcement_title": "HDPE Plastic Scrap",
        "business_whatsapp": "919876543210",
        "seller_name": "Demo Seller",
        "seller_phone": "919123456789",
        "offered_quantity": 25.0,
        "unit": "kg",
        "note": "Ready for pickup today",
    }

    with patch("app.services.n8n_automation.httpx.Client", return_value=mock_client):
        ok = trigger_n8n_pledge_webhook(payload)

    assert ok is True
    assert mock_client.post.call_args.args[0].endswith("/webhook/business-request-pledge")
    assert mock_client.post.call_args.kwargs["headers"]["x-webhook-secret"] == "shared-secret"
    assert mock_client.post.call_args.kwargs["json"]["seller_phone"] == "919123456789"
    assert mock_client.post.call_args.kwargs["json"]["business_whatsapp"] == "919876543210"
