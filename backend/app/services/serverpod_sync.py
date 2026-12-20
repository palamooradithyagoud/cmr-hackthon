from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import logging
from typing import Any, Awaitable, Callable

from sqlalchemy import select, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DataError, IntegrityError, ProgrammingError
from sqlalchemy.orm import Session

from app.config import settings
from app.db import AppBid, AppItem, AppServerpodOutbox, SessionLocal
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
    "replayed_outbox": 0,
    "last_error": None,
    "last_synced_at": None,
}

_NON_RETRYABLE_EXCEPTIONS = (ProgrammingError, IntegrityError, DataError, ValueError, TypeError)


def _to_naive_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def _dt_to_iso(dt: datetime) -> str:
    return dt.isoformat()


def _iso_to_dt(raw: str | None) -> datetime | None:
    if not raw:
        return None
    return _to_naive_utc(datetime.fromisoformat(raw))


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

    def to_json(self) -> str:
        return json.dumps(
            {
                "source_id": self.source_id,
                "seller_ref": self.seller_ref,
                "title": self.title,
                "description": self.description,
                "category": self.category,
                "condition": self.condition,
                "is_negotiable": self.is_negotiable,
                "image_url": self.image_url,
                "base_price": self.base_price,
                "current_highest_bid": self.current_highest_bid,
                "highest_bidder_ref": self.highest_bidder_ref,
                "bid_count": self.bid_count,
                "status": self.status,
                "auction_ends_at": _dt_to_iso(self.auction_ends_at),
                "sold_at": _dt_to_iso(self.sold_at) if self.sold_at else None,
                "created_at": _dt_to_iso(self.created_at),
            }
        )

    @classmethod
    def from_json(cls, raw: str) -> "ListingSyncPayload":
        d = json.loads(raw)
        now_naive = _to_naive_utc(datetime.now(timezone.utc))
        assert now_naive is not None
        return cls(
            source_id=str(d["source_id"]),
            seller_ref=str(d["seller_ref"]),
            title=str(d["title"]),
            description=str(d["description"]),
            category=str(d["category"]),
            condition=str(d.get("condition") or "Good"),
            is_negotiable=bool(d.get("is_negotiable", True)),
            image_url=str(d["image_url"]),
            base_price=float(d["base_price"]),
            current_highest_bid=(
                float(d["current_highest_bid"])
                if d.get("current_highest_bid") is not None
                else None
            ),
            highest_bidder_ref=d.get("highest_bidder_ref"),
            bid_count=int(d.get("bid_count") or 0),
            status=str(d["status"]),
            auction_ends_at=_iso_to_dt(d.get("auction_ends_at")) or now_naive,
            sold_at=_iso_to_dt(d.get("sold_at")),
            created_at=_iso_to_dt(d.get("created_at")) or now_naive,
        )


@dataclass(frozen=True)
class AuctionRecordSyncPayload:
    """Sanitized auction bid snapshot (no sensitive user/auth data)."""

    source_id: str
    listing_source_id: str
    bidder_ref: str
    amount: float
    created_at: datetime

    def to_json(self) -> str:
        return json.dumps(
            {
                "source_id": self.source_id,
                "listing_source_id": self.listing_source_id,
                "bidder_ref": self.bidder_ref,
                "amount": self.amount,
                "created_at": _dt_to_iso(self.created_at),
            }
        )

    @classmethod
    def from_json(cls, raw: str) -> "AuctionRecordSyncPayload":
        d = json.loads(raw)
        now_naive = _to_naive_utc(datetime.now(timezone.utc))
        assert now_naive is not None
        return cls(
            source_id=str(d["source_id"]),
            listing_source_id=str(d["listing_source_id"]),
            bidder_ref=str(d["bidder_ref"]),
            amount=float(d["amount"]),
            created_at=_iso_to_dt(d.get("created_at")) or now_naive,
        )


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


def _format_dt_for_engine(dt: datetime | None, engine: Engine | None) -> datetime | str | None:
    if dt is None:
        return None
    if engine is not None and engine.dialect.name == "sqlite":
        return dt.isoformat()
    return dt


def _listing_params(
    payload: ListingSyncPayload,
    synced_at: datetime,
    engine: Engine | None = None,
) -> dict[str, Any]:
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
        "auction_ends_at": _format_dt_for_engine(payload.auction_ends_at, engine),
        "sold_at": _format_dt_for_engine(payload.sold_at, engine),
        "created_at": _format_dt_for_engine(payload.created_at, engine),
        "synced_at": _format_dt_for_engine(synced_at, engine),
    }


def _bid_params(
    payload: AuctionRecordSyncPayload,
    synced_at: datetime,
    engine: Engine | None = None,
) -> dict[str, Any]:
    return {
        "source_id": payload.source_id,
        "listing_source_id": payload.listing_source_id,
        "bidder_ref": payload.bidder_ref,
        "amount": payload.amount,
        "created_at": _format_dt_for_engine(payload.created_at, engine),
        "synced_at": _format_dt_for_engine(synced_at, engine),
    }


def record_outbox_failure(
    entity_type: str,
    source_id: str,
    payload_json: str,
    error_message: str | None = None,
    db: Session | None = None,
) -> None:
    """Persist failed sync operations into primary DB outbox for later replay."""
    owns_session = db is None
    session = db or SessionLocal()
    try:
        now = datetime.now(timezone.utc)
        existing = session.scalar(
            select(AppServerpodOutbox).where(
                AppServerpodOutbox.entity_type == entity_type,
                AppServerpodOutbox.source_id == source_id,
            )
        )
        if existing is None:
            session.add(
                AppServerpodOutbox(
                    entity_type=entity_type,
                    source_id=source_id,
                    payload_json=payload_json,
                    attempts=1,
                    last_error=scrub_db_error(error_message) if error_message else None,
                    created_at=now,
                    updated_at=now,
                )
            )
        else:
            existing.payload_json = payload_json
            existing.attempts = int(existing.attempts or 0) + 1
            existing.last_error = scrub_db_error(error_message) if error_message else existing.last_error
            existing.updated_at = now
        session.commit()
    except Exception as exc:
        logger.warning("[serverpod-outbox] Failed writing outbox entry: %s", scrub_db_error(exc))
    finally:
        if owns_session:
            session.close()


def clear_outbox_entry(entity_type: str, source_id: str, db: Session | None = None) -> None:
    owns_session = db is None
    session = db or SessionLocal()
    try:
        row = session.scalar(
            select(AppServerpodOutbox).where(
                AppServerpodOutbox.entity_type == entity_type,
                AppServerpodOutbox.source_id == source_id,
            )
        )
        if row is not None:
            session.delete(row)
            session.commit()
    except Exception:
        pass
    finally:
        if owns_session:
            session.close()


def upsert_listing_sync(payload: ListingSyncPayload, engine: Engine | None = None) -> bool:
    """Idempotently upsert a single product listing by unique sourceId."""
    target_engine = engine or get_serverpod_engine()
    if target_engine is None:
        return False

    synced_at = _to_naive_utc(datetime.now(timezone.utc))
    assert synced_at is not None
    with target_engine.begin() as conn:
        conn.execute(_UPSERT_LISTING_SQL, _listing_params(payload, synced_at, target_engine))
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
            conn.execute(_UPSERT_LISTING_SQL, _listing_params(listing_payload, synced_at, target_engine))
        conn.execute(_UPSERT_BID_SQL, _bid_params(bid_payload, synced_at, target_engine))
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


def flush_serverpod_outbox(
    db: Session | None = None,
    engine: Engine | None = None,
    limit: int = 100,
) -> int:
    """Replay queued outbox operations once Serverpod is reachable again."""
    target_engine = engine or get_serverpod_engine()
    if target_engine is None:
        return 0

    owns_session = db is None
    session = db or SessionLocal()
    replayed = 0
    try:
        rows = session.scalars(
            select(AppServerpodOutbox)
            .order_by(AppServerpodOutbox.updated_at.asc())
            .limit(limit)
        ).all()

        for row in rows:
            if row.entity_type == "listing":
                upsert_listing_sync(ListingSyncPayload.from_json(row.payload_json), engine=target_engine)
            elif row.entity_type == "bid":
                bundle = json.loads(row.payload_json)
                bid_p = AuctionRecordSyncPayload.from_json(json.dumps(bundle["bid"]))
                listing_p = (
                    ListingSyncPayload.from_json(json.dumps(bundle["listing"]))
                    if bundle.get("listing")
                    else None
                )
                upsert_bid_and_listing_sync(bid_p, listing_p, engine=target_engine)
            elif row.entity_type == "delete_listing":
                delete_listing_sync(row.source_id, engine=target_engine)
            session.delete(row)
            replayed += 1

        if replayed > 0:
            session.commit()
            sync_metrics["replayed_outbox"] += replayed
        return replayed
    finally:
        if owns_session:
            session.close()


def backfill_marketplace_sync(
    db: Session | None = None,
    engine: Engine | None = None,
) -> dict[str, int]:
    """Flush pending outbox rows and sync all existing primary listings and bids to Serverpod."""
    target_engine = engine or get_serverpod_engine()
    if target_engine is None:
        return {"listings": 0, "bids": 0, "replayed": 0}

    owns_session = db is None
    session = db or SessionLocal()
    try:
        replayed = flush_serverpod_outbox(db=session, engine=target_engine)
        items = session.scalars(select(AppItem)).all()
        bids = session.scalars(select(AppBid)).all()

        synced_at = _to_naive_utc(datetime.now(timezone.utc))
        assert synced_at is not None
        with target_engine.begin() as conn:
            for item in items:
                conn.execute(
                    _UPSERT_LISTING_SQL,
                    _listing_params(build_listing_payload(item), synced_at, target_engine),
                )
            for bid in bids:
                conn.execute(
                    _UPSERT_BID_SQL,
                    _bid_params(build_bid_payload(bid), synced_at, target_engine),
                )

        sync_metrics["synced_listings"] += len(items)
        sync_metrics["synced_bids"] += len(bids)
        sync_metrics["last_synced_at"] = datetime.now(timezone.utc).isoformat()
        sync_metrics["last_error"] = None
        return {"listings": len(items), "bids": len(bids), "replayed": replayed}
    finally:
        if owns_session:
            session.close()


async def _run_with_retries(
    label: str,
    op: Callable[[], Any],
    *,
    max_retries: int | None = None,
    base_delay_seconds: float | None = None,
    on_failure: Callable[[str], None] | None = None,
) -> bool:
    """Execute sync off the event loop with smart retry (fail fast on permanent SQL errors)."""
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
            is_permanent = isinstance(exc, _NON_RETRYABLE_EXCEPTIONS)
            if not is_permanent and attempt + 1 < attempts:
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
                    "[serverpod-sync] %s failed permanently=%s after %d attempt(s): %s",
                    label,
                    is_permanent,
                    attempt + 1,
                    safe_err,
                )
                if on_failure is not None:
                    on_failure(safe_err)
                break
    return False


async def sync_listing_async(payload: ListingSyncPayload) -> bool:
    ok = await _run_with_retries(
        f"listing:{payload.source_id}",
        lambda: upsert_listing_sync(payload),
        on_failure=lambda err: record_outbox_failure("listing", payload.source_id, payload.to_json(), err),
    )
    if ok:
        await asyncio.to_thread(clear_outbox_entry, "listing", payload.source_id)
    return ok


async def sync_bid_and_listing_async(
    bid_payload: AuctionRecordSyncPayload,
    listing_payload: ListingSyncPayload | None = None,
) -> bool:
    bundle_json = json.dumps(
        {
            "bid": json.loads(bid_payload.to_json()),
            "listing": json.loads(listing_payload.to_json()) if listing_payload else None,
        }
    )
    ok = await _run_with_retries(
        f"bid:{bid_payload.source_id}",
        lambda: upsert_bid_and_listing_sync(bid_payload, listing_payload),
        on_failure=lambda err: record_outbox_failure("bid", bid_payload.source_id, bundle_json, err),
    )
    if ok:
        await asyncio.to_thread(clear_outbox_entry, "bid", bid_payload.source_id)
    return ok


async def sync_delete_listing_async(source_id: str) -> bool:
    ok = await _run_with_retries(
        f"delete_listing:{source_id}",
        lambda: delete_listing_sync(source_id),
        on_failure=lambda err: record_outbox_failure(
            "delete_listing", source_id, json.dumps({"source_id": source_id}), err
        ),
    )
    if ok:
        await asyncio.to_thread(clear_outbox_entry, "delete_listing", source_id)
        await asyncio.to_thread(clear_outbox_entry, "listing", source_id)
    return ok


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
        pass


def get_serverpod_sync_metrics() -> dict[str, Any]:
    return dict(sync_metrics)
