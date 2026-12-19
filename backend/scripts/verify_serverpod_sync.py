"""Verify Serverpod Cloud PostgreSQL connectivity and run sample listing/bid sync.

Usage (from backend/):
    python scripts/verify_serverpod_sync.py
"""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import text

from app.db import AppBid, AppItem
from app.services.serverpod_db import check_serverpod_connection, get_serverpod_engine
from app.services.serverpod_sync import (
    backfill_marketplace_sync,
    build_bid_payload,
    build_listing_payload,
    delete_listing_sync,
    upsert_bid_and_listing_sync,
    upsert_listing_sync,
)


def main() -> int:
    status = check_serverpod_connection()
    print("[serverpod] Connection status:", status)
    if not status.get("configured"):
        print("[serverpod] Set SERVERPOD_DATABASE_URL in backend/.env and retry.")
        return 1
    if not status.get("connected"):
        print("[serverpod] Could not reach Serverpod database.")
        return 1
    if not status.get("tables_ready"):
        print(
            "[serverpod] Connected, but angadi_product_listings / angadi_auction_records tables "
            "do not exist yet. Apply the angadi_cloud_server migration first."
        )
        return 1

    now = datetime.now(timezone.utc)
    sample_item = AppItem(
        id=f"sample-sync-{uuid.uuid4().hex[:8]}",
        seller_id="sample-seller-ref",
        title="Sample Steel Scrap Batch",
        description="Connection & idempotent sync verification sample",
        category="Metal & Scrap",
        condition="Good",
        is_negotiable=True,
        image_url="/uploads/sample-verification.png",
        base_price=5000.0,
        current_highest_bid=5500.0,
        highest_bidder_id="sample-bidder-ref",
        bid_count=1,
        status="auction",
        auction_ends_at=now + timedelta(hours=24),
        created_at=now,
    )
    sample_bid = AppBid(
        id=f"sample-bid-{uuid.uuid4().hex[:8]}",
        item_id=sample_item.id,
        bidder_id="sample-bidder-ref",
        amount=5500.0,
        created_at=now,
    )

    upsert_listing_sync(build_listing_payload(sample_item))
    upsert_bid_and_listing_sync(
        build_bid_payload(sample_bid),
        build_listing_payload(sample_item),
    )

    engine = get_serverpod_engine()
    assert engine is not None
    with engine.connect() as conn:
        listing_count = conn.execute(
            text('SELECT count(*) FROM "angadi_product_listings" WHERE "sourceId" = :sid'),
            {"sid": sample_item.id},
        ).scalar()
        bid_count = conn.execute(
            text('SELECT count(*) FROM "angadi_auction_records" WHERE "sourceId" = :sid'),
            {"sid": sample_bid.id},
        ).scalar()

    print(f"[serverpod] Sample sync verified (listings={listing_count}, bids={bid_count}).")
    delete_listing_sync(sample_item.id)
    backfill_counts = backfill_marketplace_sync()
    print("[serverpod] Primary backfill complete:", backfill_counts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
