from unittest.mock import AsyncMock, patch
import uuid

from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


class _MockHttpResponse:
    def __init__(self, status_code: int, payload: dict):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        return self._payload


def test_whatsapp_otp_outbound_signup_and_password_login():
    suffix = uuid.uuid4().hex[:6]
    mobile = f"98{int(suffix, 16) % 100000000:08d}"
    captured_otp: dict[str, str] = {}

    async def fake_post(self, url, headers=None, json=None):
        captured_otp["phone"] = json["phone"]
        captured_otp["otp"] = json["otp"]
        return _MockHttpResponse(200, {"sent": True})

    with TestClient(app) as client:
        with patch("httpx.AsyncClient.post", new=fake_post):
            req_res = client.post(
                "/api/auth/signup/request-otp",
                json={
                    "full_name": "Test User",
                    "mobile_number": mobile,
                    "password": "secret123",
                    "role": "user",
                },
            )
        assert req_res.status_code == 200, req_res.text
        data = req_res.json()
        assert data["outbound_sent"] is True
        assert data["delivery_method"] == "outbound"
        assert data["bot_number"] == "917330602101"
        assert captured_otp["phone"] == f"91{mobile}"

        # Resend within cooldown must return 429
        cooldown_res = client.post(
            "/api/auth/signup/request-otp",
            json={
                "full_name": "Test User",
                "mobile_number": mobile,
                "password": "secret123",
                "role": "user",
            },
        )
        assert cooldown_res.status_code == 429

        # Wrong OTP returns 400
        wrong_res = client.post(
            "/api/auth/signup/verify-otp",
            json={"challenge_id": data["challenge_id"], "otp_code": "000000"},
        )
        assert wrong_res.status_code == 400

        # Correct OTP verifies and issues JWT
        ok_res = client.post(
            "/api/auth/signup/verify-otp",
            json={"challenge_id": data["challenge_id"], "otp_code": captured_otp["otp"]},
        )
        assert ok_res.status_code == 200, ok_res.text
        login_data = ok_res.json()
        assert login_data["user"]["phone_verified"] is True
        assert login_data["user"]["full_name"] == "Test User"

        # Wrong password login fails with 401
        bad_login = client.post(
            "/api/auth/login",
            json={"username": mobile, "role": "user", "password": "wrongpassword"},
        )
        assert bad_login.status_code == 401

        # Correct password login succeeds and preserves full_name
        good_login = client.post(
            "/api/auth/login",
            json={"username": mobile, "role": "user", "password": "secret123"},
        )
        assert good_login.status_code == 200
        assert good_login.json()["user"]["full_name"] == "Test User"

        # Profile update persists full_name for /api/auth/me
        token = good_login.json()["access_token"]
        upd = client.patch(
            "/api/auth/profile",
            headers={"Authorization": f"Bearer {token}"},
            json={"full_name": "Adithya Palamoor"},
        )
        assert upd.status_code == 200
        assert upd.json()["full_name"] == "Adithya Palamoor"
        me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me_res.status_code == 200
        assert me_res.json()["full_name"] == "Adithya Palamoor"

        # Duplicate signup for already verified account returns 409
        dup_res = client.post(
            "/api/auth/signup/request-otp",
            json={
                "full_name": "Test User",
                "mobile_number": mobile,
                "password": "secret123",
                "role": "user",
            },
        )
        assert dup_res.status_code == 409


def test_whatsapp_wa_me_fallback_webhook_signup():
    suffix = uuid.uuid4().hex[:6]
    mobile = f"97{int(suffix, 16) % 100000000:08d}"

    with TestClient(app) as client:
        with patch("httpx.AsyncClient.post", new=AsyncMock(side_effect=OSError("bridge offline"))):
            req_res = client.post(
                "/api/auth/signup/request-otp",
                json={
                    "full_name": "Test Scrap Biz",
                    "mobile_number": f"+91 {mobile}",
                    "password": "bizpass123",
                    "role": "business",
                    "business_code": "GST-001",
                },
            )
        assert req_res.status_code == 200, req_res.text
        data = req_res.json()
        assert data["outbound_sent"] is False
        assert data["delivery_method"] == "wa_me_fallback"
        assert "wa.me/917330602101" in data["wa_me_link"]

        # Status before WhatsApp reply is pending
        pending = client.get(f"/api/auth/signup/status/{data['challenge_id']}")
        assert pending.status_code == 200
        assert pending.json()["status"] == "pending"

        # Simulate incoming WhatsApp message from user's phone to +91 73306 02101
        hook = client.post(
            "/api/auth/whatsapp/webhook",
            headers={"x-whatsapp-secret": settings.whatsapp_webhook_secret},
            json={
                "sender_digits": f"91{mobile}",
                "message": f"VERIFY ANGADI {data['verify_ref']}",
            },
        )
        assert hook.status_code == 200
        assert hook.json()["verified"] is True

        # Poll picks up verified status and issues JWT
        verified = client.get(f"/api/auth/signup/status/{data['challenge_id']}")
        assert verified.status_code == 200
        vdata = verified.json()
        assert vdata["status"] == "verified"
        assert vdata["access_token"]
        assert vdata["user"]["role"] == "business"
        assert vdata["user"]["phone_verified"] is True
