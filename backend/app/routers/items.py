from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from uuid import uuid4

import anyio
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, get_current_user, get_optional_user
from app.config import settings
from app.db import AppBid, AppChatMessage, AppItem, AppNotification, AppOffer, get_db
from app.services.n8n_automation import (
    insert_sell_item_in_supabase,
    is_n8n_configured,
    is_supabase_publish_configured,
    is_supabase_storage_configured,
    trigger_n8n_published_webhook,
    upload_image_to_supabase_storage,
)
from app.services.realtime import push_chat_message, push_notification
from app.services.serverpod_db import is_serverpod_configured
from app.services.serverpod_sync import (
    build_bid_payload,
    build_listing_payload,
    sync_bid_and_listing_async,
    sync_delete_listing_async,
    sync_listing_async,
)
from app.schemas import (
    BidOut,
    ItemOut,
    NegotiateRequest,
    OfferOut,
    OfferRespondRequest,
    PlaceBidRequest,
    StopBidRequest,
    UpdatePriceRequest,
)

router = APIRouter(prefix="/api/items", tags=["items"])

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "uploads"


def resolve_expired_auctions(
    db: Session,
    background_tasks: BackgroundTasks | None = None,
) -> list[AppItem]:
    """Confirm highest bid or move to direct_sale for any 24h-expired auction."""
    now = datetime.now(timezone.utc)
    expired_items = db.scalars(
        select(AppItem).where(
            AppItem.status == "auction",
            AppItem.auction_ends_at <= now,
        )
    ).all()

    changed = False
    for item in expired_items:
        has_bids = item.bid_count > 0 and item.current_highest_bid is not None
        if has_bids:
            item.status = "sold"
            item.sold_at = item.auction_ends_at
        else:
            item.status = "direct_sale"
        changed = True

    if changed:
        db.commit()
        if background_tasks is not None and is_serverpod_configured():
            for item in expired_items:
                background_tasks.add_task(sync_listing_async, build_listing_payload(item))
    return expired_items


@router.post("", response_model=ItemOut, status_code=status.HTTP_201_CREATED)
async def create_sell_item(
    background_tasks: BackgroundTasks,
    title: str = Form(..., min_length=2, max_length=120),
    description: str = Form(..., min_length=5, max_length=1000),
    category: str = Form("General"),
    base_price: float = Form(..., gt=0),
    listing_type: Literal["auction", "direct_sale"] = Form("auction"),
    image: UploadFile = File(...),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if image.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image format. Please upload JPG, PNG, WEBP, or GIF.",
        )

    raw_bytes = await image.read()
    if not raw_bytes or len(raw_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Image must be non-empty and under 5 MB.",
        )

    ext = Path(image.filename or "").suffix.lower() or ALLOWED_IMAGE_TYPES[image.content_type]
    user_dir = UPLOAD_ROOT / user.id
    user_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}{ext}"
    (user_dir / filename).write_bytes(raw_bytes)

    public_url = f"{settings.backend_public_url.rstrip('/')}/uploads/{user.id}/{filename}"
    now = datetime.now(timezone.utc)
    auction_ends_at = now + timedelta(hours=24)
    clean_title = title.strip()
    clean_description = description.strip()
    clean_category = category.strip() or "General"
    rounded_price = round(base_price, 2)

    if is_supabase_storage_configured():
        supabase_image_url = await anyio.to_thread.run_sync(
            upload_image_to_supabase_storage,
            user.id,
            filename,
            raw_bytes,
            image.content_type,
        )
        if supabase_image_url:
            public_url = supabase_image_url

    supabase_item_id: str | None = None
    if is_supabase_publish_configured():
        supabase_item_id = await anyio.to_thread.run_sync(
            lambda: insert_sell_item_in_supabase(
                title=clean_title,
                description=clean_description,
                category=clean_category,
                image_url=public_url,
                base_price=rounded_price,
                status=listing_type,
                auction_ends_at=auction_ends_at,
            )
        )

    item = AppItem(
        id=supabase_item_id or str(uuid4()),
        seller_id=user.id,
        title=clean_title,
        description=clean_description,
        category=clean_category,
        image_url=public_url,
        base_price=rounded_price,
        status=listing_type,
        auction_ends_at=auction_ends_at,
    )
    db.add(item)
    db.commit()
    db.refresh(item)

    if is_n8n_configured():
        if supabase_item_id:
            background_tasks.add_task(trigger_n8n_published_webhook, listing_type, supabase_item_id)
        else:
            print(
                f"[n8n] Skipping published webhook for item {item.id}: Supabase sell_items insert did not return an ID.",
                flush=True,
            )

    if is_serverpod_configured():
        background_tasks.add_task(sync_listing_async, build_listing_payload(item))

    return item


@router.get("/my-listings", response_model=list[ItemOut])
def get_my_listings(
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    return db.scalars(
        select(AppItem)
        .where(AppItem.seller_id == user.id)
        .order_by(AppItem.created_at.desc())
    ).all()


def _notify_outbid_whatsapp_stub(previous_bidder_id: str, item_title: str, new_amount: float) -> None:
    """Hook for future WhatsApp outbid automation (Twilio / WhatsApp Cloud API)."""
    print(
        f"[whatsapp-stub] Notify user {previous_bidder_id}: outbid on '{item_title}' (new bid: ₹{new_amount})"
    )


@router.get("/auctions", response_model=list[ItemOut])
def get_active_auctions(
    background_tasks: BackgroundTasks,
    category: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    stmt = select(AppItem).where(AppItem.status == "auction")
    if category and category != "All":
        stmt = stmt.where(AppItem.category == category)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(or_(AppItem.title.ilike(pattern), AppItem.description.ilike(pattern)))
    return db.scalars(stmt.order_by(AppItem.auction_ends_at.asc())).all()


@router.get("/direct-sale", response_model=list[ItemOut])
def get_direct_sale_items(
    background_tasks: BackgroundTasks,
    category: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    stmt = select(AppItem).where(AppItem.status == "direct_sale")
    if category and category != "All":
        stmt = stmt.where(AppItem.category == category)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(or_(AppItem.title.ilike(pattern), AppItem.description.ilike(pattern)))
    return db.scalars(stmt.order_by(AppItem.created_at.desc())).all()


@router.get("/my-bids", response_model=list[ItemOut])
def get_my_bids_and_purchases(
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    bid_item_ids = db.scalars(
        select(AppBid.item_id).where(AppBid.bidder_id == user.id).distinct()
    ).all()
    stmt = select(AppItem).where(
        or_(
            AppItem.id.in_(bid_item_ids) if bid_item_ids else False,
            AppItem.highest_bidder_id == user.id,
        )
    )
    return db.scalars(stmt.order_by(AppItem.created_at.desc())).all()


@router.post("/{item_id}/stop-bid", response_model=ItemOut)
def stop_auction_early(
    item_id: str,
    body: StopBidRequest,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.seller_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the item owner")
    if item.status != "auction":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot stop auction because item is already '{item.status}'",
        )

    has_bids = item.bid_count > 0 and item.current_highest_bid is not None
    if has_bids:
        item.status = "sold"
        item.sold_at = datetime.now(timezone.utc)
    else:
        item.status = body.zero_bid_action

    db.commit()
    db.refresh(item)
    if is_serverpod_configured():
        background_tasks.add_task(sync_listing_async, build_listing_payload(item))
    return item


@router.post("/{item_id}/bid", response_model=ItemOut)
def place_bid(
    item_id: str,
    body: PlaceBidRequest,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.status != "auction":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bidding is closed for this item",
        )
    if item.seller_id == user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot bid on your own listing",
        )

    amount = round(body.amount, 2)
    if item.current_highest_bid is None:
        if amount < item.base_price:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"First bid must be at least the base price ({item.base_price})",
            )
    elif amount <= item.current_highest_bid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Bid must be higher than current highest bid ({item.current_highest_bid})",
        )

    previous_bidder_id = item.highest_bidder_id
    bid = AppBid(item_id=item_id, bidder_id=user.id, amount=amount)
    db.add(bid)
    item.current_highest_bid = amount
    item.highest_bidder_id = user.id
    item.bid_count += 1
    db.flush()

    push_notification(
        db,
        user_id=item.seller_id,
        actor_id=user.id,
        actor_username=user.username,
        item_id=item.id,
        item_title=item.title,
        notif_type="bid",
        message=f"{user.username} placed a bid of ₹{amount:,.0f} on \"{item.title}\"",
    )
    if previous_bidder_id and previous_bidder_id != user.id:
        push_notification(
            db,
            user_id=previous_bidder_id,
            actor_id=user.id,
            actor_username=user.username,
            item_id=item.id,
            item_title=item.title,
            notif_type="bid",
            message=f"You were outbid on \"{item.title}\" — new highest bid ₹{amount:,.0f}",
        )
        _notify_outbid_whatsapp_stub(previous_bidder_id, item.title, amount)

    db.commit()
    db.refresh(item)
    db.refresh(bid)
    if is_serverpod_configured():
        background_tasks.add_task(
            sync_bid_and_listing_async,
            build_bid_payload(bid),
            build_listing_payload(item),
        )
    return item


@router.post("/{item_id}/view")
def record_item_view(
    item_id: str,
    user: CurrentUser | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Notify the seller in real time when someone views their product."""
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")

    if user and user.id == item.seller_id:
        return {"recorded": False, "reason": "owner"}

    actor_id = user.id if user else None
    actor_name = user.username if user else "A visitor"

    recent = db.scalar(
        select(AppNotification)
        .where(
            AppNotification.user_id == item.seller_id,
            AppNotification.item_id == item.id,
            AppNotification.notif_type == "view",
            AppNotification.actor_username == actor_name,
        )
        .order_by(AppNotification.created_at.desc())
        .limit(1)
    )
    if recent and recent.created_at:
        created = (
            recent.created_at.replace(tzinfo=timezone.utc)
            if recent.created_at.tzinfo is None
            else recent.created_at
        )
        if (datetime.now(timezone.utc) - created).total_seconds() < 45:
            return {"recorded": False, "reason": "deduplicated"}

    push_notification(
        db,
        user_id=item.seller_id,
        actor_id=actor_id,
        actor_username=actor_name,
        item_id=item.id,
        item_title=item.title,
        notif_type="view",
        message=f"{actor_name} viewed your product \"{item.title}\"",
    )
    db.commit()
    return {"recorded": True, "viewer": actor_name}


@router.post("/{item_id}/buy", response_model=ItemOut)
def buy_direct_sale_item(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.status != "direct_sale":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Item is not available for direct purchase",
        )
    if item.seller_id == user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot buy your own listing",
        )

    item.status = "sold"
    item.highest_bidder_id = user.id
    item.current_highest_bid = item.base_price
    item.sold_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(item)
    if is_serverpod_configured():
        background_tasks.add_task(sync_listing_async, build_listing_payload(item))
    return item


@router.get("/{item_id}", response_model=ItemOut)
def get_item_detail(
    item_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    ends_at = item.auction_ends_at
    if ends_at is not None and ends_at.tzinfo is None:
        ends_at = ends_at.replace(tzinfo=timezone.utc)
    if item.status == "auction" and ends_at is not None and ends_at <= datetime.now(timezone.utc):
        resolve_expired_auctions(db, background_tasks)
        db.refresh(item)
    return item


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.seller_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the item owner")

    # Best-effort cleanup of local uploaded file if stored under UPLOAD_ROOT/user.id
    if item.image_url and f"/uploads/{user.id}/" in item.image_url:
        filename = item.image_url.rsplit("/", 1)[-1]
        candidate = (UPLOAD_ROOT / user.id / filename).resolve()
        if candidate.parent == (UPLOAD_ROOT / user.id).resolve() and candidate.is_file():
            candidate.unlink(missing_ok=True)

    db.delete(item)
    db.commit()
    if is_serverpod_configured():
        background_tasks.add_task(sync_delete_listing_async, item_id)
    return None


@router.post("/{item_id}/negotiate", response_model=OfferOut, status_code=status.HTTP_201_CREATED)
def submit_negotiation_offer(
    item_id: str,
    body: NegotiateRequest,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db, background_tasks)
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.status != "direct_sale":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Negotiation is only available for Normal Sale items",
        )
    if item.seller_id == user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot negotiate on your own listing",
        )

    offer = AppOffer(
        item_id=item_id,
        buyer_id=user.id,
        buyer_username=user.username,
        amount=round(body.amount, 2),
        status="pending",
    )
    db.add(offer)
    db.flush()

    custom_msg = (body.message or "").strip()
    chat_body = custom_msg or f"Offered ₹{offer.amount:,.0f} for \"{item.title}\""
    notif_msg = (
        f"{user.username}: {custom_msg}"
        if custom_msg
        else f"{user.username} offered ₹{offer.amount:,.0f} on \"{item.title}\""
    )

    push_chat_message(
        db,
        item_id=item.id,
        seller_id=item.seller_id,
        buyer_id=user.id,
        sender_id=user.id,
        sender_username=user.username,
        body=chat_body,
        offer_amount=offer.amount,
        offer_id=offer.id,
        offer_status="pending",
    )
    push_notification(
        db,
        user_id=item.seller_id,
        actor_id=user.id,
        actor_username=user.username,
        item_id=item.id,
        item_title=item.title,
        notif_type="offer",
        message=notif_msg,
        buyer_id=user.id,
    )

    db.commit()
    db.refresh(offer)
    return offer


@router.get("/{item_id}/offers", response_model=list[OfferOut])
def get_item_offers(item_id: str, db: Session = Depends(get_db)):
    return db.scalars(
        select(AppOffer)
        .where(AppOffer.item_id == item_id)
        .order_by(AppOffer.created_at.desc())
    ).all()


@router.post("/offers/{offer_id}/respond", response_model=OfferOut)
def respond_to_offer(
    offer_id: str,
    body: OfferRespondRequest,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    offer = db.get(AppOffer, offer_id)
    if not offer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Offer not found")
    item = db.get(AppItem, offer.item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.seller_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the item owner")
    if offer.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Offer is already '{offer.status}'",
        )

    offer.status = body.action
    if body.action == "accepted":
        if item.status != "direct_sale":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Item is no longer available for sale",
            )
        item.status = "sold"
        item.highest_bidder_id = offer.buyer_id
        item.current_highest_bid = offer.amount
        item.sold_at = datetime.now(timezone.utc)

    # Update matching offer chat card status & notify buyer in chat + notifications
    linked_msgs = db.scalars(
        select(AppChatMessage).where(AppChatMessage.offer_id == offer.id)
    ).all()
    for m in linked_msgs:
        m.offer_status = body.action

    status_verb = "Accepted" if body.action == "accepted" else "Declined"
    push_chat_message(
        db,
        item_id=item.id,
        seller_id=item.seller_id,
        buyer_id=offer.buyer_id,
        sender_id=user.id,
        sender_username=user.username,
        body=f"{status_verb} offer of ₹{offer.amount:,.0f} for \"{item.title}\"",
    )
    push_notification(
        db,
        user_id=offer.buyer_id,
        actor_id=user.id,
        actor_username=user.username,
        item_id=item.id,
        item_title=item.title,
        notif_type=f"offer_{body.action}",
        message=f"Seller {status_verb.lower()} your ₹{offer.amount:,.0f} offer on \"{item.title}\"",
        buyer_id=offer.buyer_id,
    )

    db.commit()
    db.refresh(offer)
    if body.action == "accepted" and is_serverpod_configured():
        db.refresh(item)
        background_tasks.add_task(sync_listing_async, build_listing_payload(item))
    return offer


@router.get("/{item_id}/bids", response_model=list[BidOut])
def get_item_bids(item_id: str, db: Session = Depends(get_db)):
    return db.scalars(
        select(AppBid).where(AppBid.item_id == item_id).order_by(AppBid.amount.desc())
    ).all()


@router.post("/{item_id}/simulate-expiry", response_model=ItemOut)
def simulate_expiry_for_demo(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Demo helper: fast-forwards an auction past 24h and runs expiry resolution."""
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.seller_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the item owner")
    if item.status != "auction":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Item is not in auction"
        )

    item.auction_ends_at = datetime.now(timezone.utc) - timedelta(seconds=5)
    db.commit()
    resolve_expired_auctions(db, background_tasks)
    db.refresh(item)
    return item


@router.patch("/{item_id}/price", response_model=ItemOut)
def update_direct_sale_price(
    item_id: str,
    body: UpdatePriceRequest,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.seller_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the item owner")
    if item.status != "direct_sale":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Price can only be edited on Normal Sale items",
        )
    item.base_price = round(body.price, 2)
    db.commit()
    db.refresh(item)
    if is_serverpod_configured():
        background_tasks.add_task(sync_listing_async, build_listing_payload(item))
    return item


@router.post("/{item_id}/cancel", response_model=ItemOut)
def cancel_direct_sale_item(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.seller_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the item owner")
    if item.status != "direct_sale":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only Normal Sale items can be cancelled here",
        )
    item.status = "cancelled"
    db.commit()
    db.refresh(item)
    if is_serverpod_configured():
        background_tasks.add_task(sync_listing_async, build_listing_payload(item))
    return item


@router.post("/{item_id}/move-to-auction", response_model=ItemOut)
def move_direct_sale_to_auction(
    item_id: str,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.seller_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not the item owner")
    if item.status != "direct_sale":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only Normal Sale items can be moved to auction",
        )
    item.status = "auction"
    item.auction_ends_at = datetime.now(timezone.utc) + timedelta(hours=24)
    db.commit()
    db.refresh(item)
    if is_serverpod_configured():
        background_tasks.add_task(sync_listing_async, build_listing_payload(item))
    return item
