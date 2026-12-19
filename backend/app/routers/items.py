from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, get_current_user
from app.config import settings
from app.db import AppBid, AppItem, get_db
from app.schemas import BidOut, ItemOut, PlaceBidRequest, StopBidRequest

router = APIRouter(prefix="/api/items", tags=["items"])

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "uploads"


def resolve_expired_auctions(db: Session) -> None:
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


@router.post("", response_model=ItemOut, status_code=status.HTTP_201_CREATED)
async def create_sell_item(
    title: str = Form(..., min_length=2, max_length=120),
    description: str = Form(..., min_length=5, max_length=1000),
    category: str = Form("General"),
    base_price: float = Form(..., gt=0),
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

    item = AppItem(
        seller_id=user.id,
        title=title.strip(),
        description=description.strip(),
        category=category.strip() or "General",
        image_url=public_url,
        base_price=round(base_price, 2),
        status="auction",
        auction_ends_at=now + timedelta(hours=24),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.get("/my-listings", response_model=list[ItemOut])
def get_my_listings(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db)
    return db.scalars(
        select(AppItem)
        .where(AppItem.seller_id == user.id)
        .order_by(AppItem.created_at.desc())
    ).all()


@router.get("/auctions", response_model=list[ItemOut])
def get_active_auctions(db: Session = Depends(get_db)):
    resolve_expired_auctions(db)
    return db.scalars(
        select(AppItem)
        .where(AppItem.status == "auction")
        .order_by(AppItem.auction_ends_at.asc())
    ).all()


@router.get("/direct-sale", response_model=list[ItemOut])
def get_direct_sale_items(db: Session = Depends(get_db)):
    resolve_expired_auctions(db)
    return db.scalars(
        select(AppItem)
        .where(AppItem.status == "direct_sale")
        .order_by(AppItem.created_at.desc())
    ).all()


@router.post("/{item_id}/stop-bid", response_model=ItemOut)
def stop_auction_early(
    item_id: str,
    body: StopBidRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db)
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
    return item


@router.post("/{item_id}/bid", response_model=ItemOut)
def place_bid(
    item_id: str,
    body: PlaceBidRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolve_expired_auctions(db)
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

    bid = AppBid(item_id=item_id, bidder_id=user.id, amount=amount)
    db.add(bid)
    item.current_highest_bid = amount
    item.highest_bidder_id = user.id
    item.bid_count += 1
    db.commit()
    db.refresh(item)
    return item


@router.get("/{item_id}/bids", response_model=list[BidOut])
def get_item_bids(item_id: str, db: Session = Depends(get_db)):
    return db.scalars(
        select(AppBid).where(AppBid.item_id == item_id).order_by(AppBid.amount.desc())
    ).all()


@router.post("/{item_id}/simulate-expiry", response_model=ItemOut)
def simulate_expiry_for_demo(
    item_id: str,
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
    resolve_expired_auctions(db)
    db.refresh(item)
    return item
