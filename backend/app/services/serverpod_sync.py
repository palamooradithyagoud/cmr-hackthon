from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
import logging
from typing import Any, Awaitable, Callable

from sqlalchemy import select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.config import settings
from app.db import AppBid, AppItem, SessionLocal
from app.services.serverpod_db import (
    get_serverpod_engine,
    is_serverpod_configured,
    scrub_db_error,
)

logger = logging.getLogger("angadi.serverpod_sync")

sync_metrics: dict[str, Any] = {
    "synced_listings": 0,
    "synced_bids": 0,
    "deleted_listings": 0,
    "failed_syncs": 0,
    "last_error": None,
    "last_synced_at": None,
}


def _to_naive_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


@dataclass(frozen=True)
class ListingSyncPayload:
    """Sanitized marketplace listing snapshot (no sensitive user/auth data)."""

    source_id: str
    seller_ref: str
    title: str
    description: str
    category: str
    condition: str
    is_negotiable: bool
    image_url: str
    base_price: float
    current_highest_bid: float | None
    highest_bidder_ref: str | None
    bid_count: int
    status: str
    auction_ends_at: datetime
    sold_at: datetime | None
    created_at: datetime


@dataclass(frozen=True)
class AuctionRecordSyncPayload:
    """Sanitized auction bid snapshot (no sensitive user/auth data)."""

    source_id: str
    listing_source_id: str
    bidder_ref: str
    amount: float
    created_at: datetime


def build_listing_payload(item: AppItem) -> ListingSyncPayload:
    now_naive = _to_naive_utc(datetime.now(timezone.utc))
    assert now_naive is not None
    return ListingSyncPayload(
        source_id=str(item.id),
        seller_ref=str(item.seller_id),
        title=item.title,
        description=item.description,
        category=item.category,
        condition=item.condition or "Good",
        is_negotiable=bool(item.is_negotiable),
        image_url=item.image_url,
        base_price=float(item.base_price),
        current_highest_bid=(
            float(item.current_highest_bid)
            if item.current_highest_bid is not None
            else None
        ),
        highest_bidder_ref=(
            str(item.highest_bidder_id) if item.highest_bidder_id else None
        ),
        bid_count=int(item.bid_count or 0),
        status=str(item.status),
        auction_ends_at=_to_naive_utc(item.auction_ends_at) or now_naive,
        sold_at=_to_naive_utc(item.sold_at),
        created_at=_to_naive_utc(item.created_at) or now_naive,
    )


def build_bid_payload(bid: AppBid) -> AuctionRecordSyncPayload:
    now_naive = _to_naive_utc(datetime.now(timezone.utc))
    assert now_naive is not None
    return AuctionRecordSyncPayload(
        source_id=str(bid.id),
        listing_source_id=str(bid.item_id),
        bidder_ref=str(bid.bidder_id),
        amount=float(bid.amount),
        created_at=_to_naive_utc(bid.created_at) or now_naive,
    )


_UPSERT_LISTING_SQL = text(
    """
    INSERT INTO "angadi_product_listings" (
        "sourceId",
        "sellerRef",
        "title",
        "description",
        "category",
        "condition",
        "isNegotiable",
        "imageUrl",
        "basePrice",
        "currentHighestBid",
        "highestBidderRef",
        "bidCount",
        "status",
        "auctionEndsAt",
        "soldAt",
        "createdAt",
        "syncedAt"
    ) VALUES (
        :source_id,
        :seller_ref,
        :title,
        :description,
        :category,
        :condition,
        :is_negotiable,
        :image_url,
        :base_price,
        :current_highest_bid,
        :highest_bidder_ref,
        :bid_count,
        :status,
        :auction_ends_at,
        :sold_at,
        :created_at,
        :synced_at
    )
    ON CONFLICT ("sourceId") DO UPDATE SET
        "sellerRef" = EXCLUDED."sellerRef",
        "title" = EXCLUDED."title",
        "description" = EXCLUDED."description",
        "category" = EXCLUDED."category",
        "condition" = EXCLUDED."condition",
        "isNegotiable" = EXCLUDED."isNegotiable",
        "imageUrl" = EXCLUDED."imageUrl",
        "basePrice" = EXCLUDED."basePrice",
        "currentHighestBid" = EXCLUDED."currentHighestBid",
        "highestBidderRef" = EXCLUDED."highestBidderRef",
        "bidCount" = EXCLUDED."bidCount",
        "status" = EXCLUDED."status",
        "auctionEndsAt" = EXCLUDED."auctionEndsAt",
        "soldAt" = EXCLUDED."soldAt",
        "syncedAt" = EXCLUDED."syncedAt"
    """
)

_UPSERT_BID_SQL = text(
    """
    INSERT INTO "angadi_auction_records" (
        "sourceId",
        "listingSourceId",
        "bidderRef",
        "amount",
        "createdAt",
        "syncedAt"
    ) VALUES (
        :source_id,
        :listing_source_id,
        :bidder_ref,
        :amount,
        :created_at,
        :synced_at
    )
    ON CONFLICT ("sourceId") DO UPDATE SET
        "listingSourceId" = EXCLUDED."listingSourceId",
        "bidderRef" = EXCLUDED."bidderRef",
        "amount" = EXCLUDED."amount",
        "syncedAt" = EXCLUDED."syncedAt"
    """
)

_DELETE_LISTING_SQL = text(
    'DELETE FROM "angadi_product_listings" WHERE "sourceId" = :source_id'
)
_DELETE_LISTING_BIDS_SQL = text(
    'DELETE FROM "angadi_auction_records" WHERE "listingSourceId" = :source_id'
)


def _listing_params(payload: ListingSyncPayload, synced_at: datetime) -> dict[str, Any]:
    return {
        "source_id": payload.source_id,
        "seller_ref": payload.seller_ref,
        "title": payload.title,
        "description": payload.description,
        "category": payload.category,
        "condition": payload.condition,
        "is_negotiable": payload.is_negotiable,
        "image_url": payload.image_url,
        "base_price": payload.base_price,
        "current_highest_bid": payload.current_highest_bid,
        "highest_bidder_ref": payload.highest_bidder_ref,
        "bid_count": payload.bid_count,
        "status": payload.status,
        "auction_ends_at": payload.auction_ends_at,
        "sold_at": payload.sold_at,
        "created_at": payload.created_at,
        "synced_at": synced_at,
    }


def _bid_params(payload: AuctionRecordSyncPayload, synced_at: datetime) -> dict[str, Any]:
    return {
        "source_id": payload.source_id,
        "listing_source_id": payload.listing_source_id,
        "bidder_ref": payload.bidder_ref,
        "amount": payload.amount,
        "created_at": payload.created_at,
        "synced_at": synced_at,
    }


def upsert_listing_sync(payload: ListingSyncPayload, engine: Engine | None = None) -> bool:
    """Idempotently upsert a single product listing by unique sourceId."""
    target_engine = engine or get_serverpod_engine()
    if target_engine is None:
        return False

    synced_at = _to_naive_utc(datetime.now(timezone.utc))
    assert synced_at is not None
    with target_engine.begin() as conn:
        conn.execute(_UPSERT_LISTING_SQL, _listing_params(payload, synced_at))
    sync_metrics["synced_listings"] += 1
    sync_metrics["last_synced_at"] = datetime.now(timezone.utc).isoformat()
    sync_metrics["last_error"] = None
    return True


def upsert_bid_and_listing_sync(
    bid_payload: AuctionRecordSyncPayload,
    listing_payload: ListingSyncPayload | None = None,
    engine: Engine | None = None,
) -> bool:
    """Idempotently upsert an auction bid record and optionally its parent listing."""
    target_engine = engine or get_serverpod_engine()
    if target_engine is None:
        return False

    synced_at = _to_naive_utc(datetime.now(timezone.utc))
    assert synced_at is not None
    with target_engine.begin() as conn:
        if listing_payload is not None:
            conn.execute(_UPSERT_LISTING_SQL, _listing_params(listing_payload, synced_at))
        conn.execute(_UPSERT_BID_SQL, _bid_params(bid_payload, synced_at))
    if listing_payload is not None:
        sync_metrics["synced_listings"] += 1
    sync_metrics["synced_bids"] += 1
    sync_metrics["last_synced_at"] = datetime.now(timezone.utc).isoformat()
    sync_metrics["last_error"] = None
    return True


def delete_listing_sync(source_id: str, engine: Engine | None = None) -> bool:
    """Remove a deleted listing and its bids from Serverpod without failing if absent."""
    target_engine = engine or get_serverpod_engine()
    if target_engine is None:
        return False

    with target_engine.begin() as conn:
        conn.execute(_DELETE_LISTING_BIDS_SQL, {"source_id": source_id})
        conn.execute(_DELETE_LISTING_SQL, {"source_id": source_id})
    sync_metrics["deleted_listings"] += 1
    sync_metrics["last_synced_at"] = datetime.now(timezone.utc).isoformat()
    sync_metrics["last_error"] = None
    return True


def backfill_marketplace_sync(
    db: Session | None = None,
    engine: Engine | None = None,
) -> dict[str, int]:
    """Synchronize all existing primary listings and auction bids to Serverpod."""
    target_engine = engine or get_serverpod_engine()
    if target_engine is None:
        return {"listings": 0, "bids": 0}

    owns_session = db is None
    session = db or SessionLocal()
    try:
        items = session.scalars(select(AppItem)).all()
        bids = session.scalars(select(AppBid)).all()

        synced_at = _to_naive_utc(datetime.now(timezone.utc))
        assert synced_at is not None
        with target_engine.begin() as conn:
            for item in items:
                conn.execute(
                    _UPSERT_LISTING_SQL,
                    _listing_params(build_listing_payload(item), synced_at),
                )
            for bid in bids:
                conn.execute(
                    _UPSERT_BID_SQL,
                    _bid_params(build_bid_payload(bid), synced_at),
                )

        sync_metrics["synced_listings"] += len(items)
        sync_metrics["synced_bids"] += len(bids)
        sync_metrics["last_synced_at"] = datetime.now(timezone.utc).isoformat()
        sync_metrics["last_error"] = None
        return {"listings": len(items), "bids": len(bids)}
    finally:
        if owns_session:
            session.close()


async def _run_with_retries(
    label: str,
    op: Callable[[], Any],
    *,
    max_retries: int | None = None,
    base_delay_seconds: float | None = None,
) -> bool:
    """Execute sync operation off the event loop with exponential backoff retries."""
    if not is_serverpod_configured():
        return False

    attempts = max(1, max_retries if max_retries is not None else settings.serverpod_sync_max_retries)
    base_delay = (
        base_delay_seconds
        if base_delay_seconds is not None
        else settings.serverpod_sync_retry_base_seconds
    )

    for attempt in range(attempts):
        try:
            await asyncio.to_thread(op)
            return True
        except Exception as exc:
            safe_err = scrub_db_error(exc)
            sync_metrics["last_error"] = safe_err
            if attempt + 1 < attempts:
                delay = max(0.0, base_delay * (2**attempt))
                logger.warning(
                    "[serverpod-sync] %s failed (attempt %d/%d): %s — retrying in %.1fs",
                    label,
                    attempt + 1,
                    attempts,
                    safe_err,
                    delay,
                )
                await asyncio.sleep(delay)
            else:
                sync_metrics["failed_syncs"] += 1
                logger.error(
                    "[serverpod-sync] %s exhausted %d attempts: %s",
                    label,
                    attempts,
                    safe_err,
                )
    return False


async def sync_listing_async(payload: ListingSyncPayload) -> bool:
    return await _run_with_retries(
        f"listing:{payload.source_id}",
        lambda: upsert_listing_sync(payload),
    )


async def sync_bid_and_listing_async(
    bid_payload: AuctionRecordSyncPayload,
    listing_payload: ListingSyncPayload | None = None,
) -> bool:
    return await _run_with_retries(
        f"bid:{bid_payload.source_id}",
        lambda: upsert_bid_and_listing_sync(bid_payload, listing_payload),
    )


async def sync_delete_listing_async(source_id: str) -> bool:
    return await _run_with_retries(
        f"delete_listing:{source_id}",
        lambda: delete_listing_sync(source_id),
    )


async def sync_initial_backfill_async() -> bool:
    return await _run_with_retries(
        "initial_backfill",
        lambda: backfill_marketplace_sync(),
    )


def schedule_background_coro(coro_factory: Callable[[], Awaitable[Any]]) -> None:
    """Safely fire-and-forget an async sync task when an event loop is running."""
    if not is_serverpod_configured():
        return
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(coro_factory())
    except RuntimeError:
        # No active event loop (e.g., synchronous caller outside ASGI) — ignore safely
        pass


def get_serverpod_sync_metrics() -> dict[str, Any]:
    return dict(sync_metrics)
