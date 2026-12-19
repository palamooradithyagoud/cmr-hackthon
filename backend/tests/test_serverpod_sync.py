import asyncio
from datetime import datetime, timedelta, timezone
import io
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.config import settings
from app.db import AppBid, AppItem
from app.main import app
from app.services.serverpod_db import (
    check_serverpod_connection,
    dispose_serverpod_engine,
    normalize_serverpod_db_url,
    scrub_db_error,
)
from app.services.serverpod_sync import (
    _run_with_retries,
    backfill_marketplace_sync,
    build_bid_payload,
    build_listing_payload,
    delete_listing_sync,
    sync_metrics,
    upsert_bid_and_listing_sync,
    upsert_listing_sync,
)


def _make_serverpod_sqlite_mirror():
    """Create a standalone DB mirroring Serverpod's migration.sql schema for tests."""
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE "angadi_product_listings" (
                    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
                    "sourceId" TEXT NOT NULL,
                    "sellerRef" TEXT NOT NULL,
                    "title" TEXT NOT NULL,
                    "description" TEXT NOT NULL,
                    "category" TEXT NOT NULL,
                    "condition" TEXT NOT NULL,
                    "isNegotiable" BOOLEAN NOT NULL,
                    "imageUrl" TEXT NOT NULL,
                    "basePrice" REAL NOT NULL,
                    "currentHighestBid" REAL,
                    "highestBidderRef" TEXT,
                    "bidCount" INTEGER NOT NULL,
                    "status" TEXT NOT NULL,
                    "auctionEndsAt" TIMESTAMP NOT NULL,
                    "soldAt" TIMESTAMP,
                    "createdAt" TIMESTAMP NOT NULL,
                    "syncedAt" TIMESTAMP NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                'CREATE UNIQUE INDEX "angadi_listing_source_id_idx" ON "angadi_product_listings" ("sourceId")'
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE "angadi_auction_records" (
                    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
                    "sourceId" TEXT NOT NULL,
                    "listingSourceId" TEXT NOT NULL,
                    "bidderRef" TEXT NOT NULL,
                    "amount" REAL NOT NULL,
                    "createdAt" TIMESTAMP NOT NULL,
                    "syncedAt" TIMESTAMP NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                'CREATE UNIQUE INDEX "angadi_auction_source_id_idx" ON "angadi_auction_records" ("sourceId")'
            )
        )
    return engine


def test_serverpod_url_normalization_and_credential_scrubbing():
    cloud_url = "postgres://postgres:supersecret123@ep-demo.us-east-1.aws.neon.tech:5432/angadi_cloud"
    normalized = normalize_serverpod_db_url(cloud_url)
    assert normalized.startswith("postgresql+psycopg://")
    assert "sslmode=require" in normalized

    local_url = "postgresql://postgres:localpass@localhost:8090/angadi_cloud"
    assert "sslmode=require" not in normalize_serverpod_db_url(local_url)

    scrubbed = scrub_db_error(f"connection failed to {cloud_url}")
    assert "supersecret123" not in scrubbed
    assert "postgres:***@" in scrubbed


def test_serverpod_idempotent_sync_prevents_duplicates_and_excludes_pii():
    mirror = _make_serverpod_sqlite_mirror()
    now = datetime.now(timezone.utc)
    item = AppItem(
        id=f"sample-item-{uuid.uuid4().hex[:8]}",
        seller_id="seller-uuid-123",
        title="Sample Copper Scrap 25kg",
        description="Clean bare bright copper coils",
        category="Metal & Scrap",
        condition="Good",
        is_negotiable=True,
        image_url="/uploads/sample.png",
        base_price=12500.0,
        current_highest_bid=None,
        highest_bidder_id=None,
        bid_count=0,
        status="auction",
        auction_ends_at=now + timedelta(hours=24),
        created_at=now,
    )
    payload = build_listing_payload(item)
    payload_keys = set(payload.__dataclass_fields__.keys())
    assert payload_keys.isdisjoint({"password", "password_hash", "otp_code", "access_token", "username", "phone"})

    # Sync same listing twice with updated bid values -> single row via unique sourceId
    assert upsert_listing_sync(payload, engine=mirror) is True
    item.current_highest_bid = 13200.0
    item.highest_bidder_id = "bidder-uuid-456"
    item.bid_count = 1
    updated_payload = build_listing_payload(item)

    bid = AppBid(
        id=f"sample-bid-{uuid.uuid4().hex[:8]}",
        item_id=item.id,
        bidder_id="bidder-uuid-456",
        amount=13200.0,
        created_at=now,
    )
    bid_payload = build_bid_payload(bid)
    assert upsert_bid_and_listing_sync(bid_payload, updated_payload, engine=mirror) is True
    # Duplicate bid re-sync must upsert rather than insert duplicate row
    assert upsert_bid_and_listing_sync(bid_payload, updated_payload, engine=mirror) is True

    with mirror.connect() as conn:
        listing_rows = conn.execute(
            text('SELECT "sourceId", "bidCount", "currentHighestBid" FROM "angadi_product_listings"')
        ).all()
        bid_rows = conn.execute(
            text('SELECT "sourceId", "amount" FROM "angadi_auction_records"')
        ).all()

    assert len(listing_rows) == 1
    assert listing_rows[0][0] == item.id
    assert listing_rows[0][1] == 1
    assert listing_rows[0][2] == 13200.0
    assert len(bid_rows) == 1
    assert bid_rows[0][0] == bid.id

    # Delete sync removes listing & associated bids cleanly
    assert delete_listing_sync(item.id, engine=mirror) is True
    with mirror.connect() as conn:
        assert conn.execute(text('SELECT count(*) FROM "angadi_product_listings"')).scalar() == 0
        assert conn.execute(text('SELECT count(*) FROM "angadi_auction_records"')).scalar() == 0


def test_async_retry_and_primary_app_resilience_when_serverpod_down(monkeypatch):
    monkeypatch.setattr(
        settings,
        "serverpod_database_url",
        "postgresql://postgres:npg_secret@nonexistent-host.invalid:5432/angadi_cloud",
    )
    monkeypatch.setattr(settings, "serverpod_sync_enabled", True)
    monkeypatch.setattr(settings, "serverpod_sync_retry_base_seconds", 0.0)

    attempts = {"count": 0}

    def failing_op():
        attempts["count"] += 1
        raise RuntimeError("could not connect to postgresql://postgres:npg_secret@host/db")

    before_failures = sync_metrics["failed_syncs"]
    ok = asyncio.run(
        _run_with_retries(
            "test_retry",
            failing_op,
            max_retries=3,
            base_delay_seconds=0.0,
        )
    )
    assert ok is False
    assert attempts["count"] == 3
    assert sync_metrics["failed_syncs"] == before_failures + 1
    assert "npg_secret" not in (sync_metrics["last_error"] or "")

    # Main FastAPI app must continue working normally even when Serverpod fails
    with TestClient(app) as client:
        login_res = client.post("/api/auth/login", json={"username": "resilient_seller", "role": "user"})
        assert login_res.status_code == 200
        token = login_res.json()["access_token"]

        with patch("app.services.serverpod_sync.upsert_listing_sync", side_effect=OSError("Serverpod down")):
            create_res = client.post(
                "/api/items",
                headers={"Authorization": f"Bearer {token}"},
                data={
                    "title": "Sample Cardboard 100kg",
                    "description": "Clean dry bundled cartons",
                    "category": "Papers & Books",
                    "base_price": "1800",
                    "listing_type": "auction",
                },
                files={"image": ("cardboard.png", io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32), "image/png")},
            )
        assert create_res.status_code == 201, create_res.text

    # Unconfigured / unreachable check must never raise or expose password
    status_info = check_serverpod_connection()
    assert status_info["configured"] is True
    assert status_info["connected"] is False
    assert "npg_secret" not in str(status_info.get("error") or "")

    monkeypatch.setattr(settings, "serverpod_database_url", "")
    dispose_serverpod_engine()
    assert backfill_marketplace_sync() == {"listings": 0, "bids": 0}
