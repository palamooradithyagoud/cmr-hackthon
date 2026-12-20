from pathlib import Path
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
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, get_current_user
from app.config import settings
from app.db import AppAnnouncement, AppPledge, get_db
from app.services.n8n_automation import (
    is_n8n_pledge_configured,
    is_supabase_storage_configured,
    normalize_whatsapp_digits,
    trigger_n8n_pledge_webhook,
    upload_image_to_supabase_storage,
)
from app.schemas import (
    AnnouncementCreateRequest,
    AnnouncementOut,
    AnnouncementStatusRequest,
    PledgeOut,
    PledgeRespondRequest,
)

router = APIRouter(prefix="/api/announcements", tags=["announcements"])
UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "uploads"
ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


async def _save_uploaded_image(
    image: UploadFile | None, subfolder: str, owner_id: str
) -> str | None:
    """Validate and persist an optional uploaded image, returning its public URL."""
    if image is None or not image.filename:
        return None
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

    ext = Path(image.filename).suffix.lower() or ALLOWED_IMAGE_TYPES[image.content_type]
    target_dir = UPLOAD_ROOT / subfolder / owner_id
    target_dir.mkdir(parents=True, exist_ok=True)
    fname = f"{uuid4().hex}{ext}"
    (target_dir / fname).write_bytes(raw_bytes)
    public_url = f"{settings.backend_public_url.rstrip('/')}/uploads/{subfolder}/{owner_id}/{fname}"
    if is_supabase_storage_configured():
        supabase_url = await anyio.to_thread.run_sync(
            upload_image_to_supabase_storage,
            f"{subfolder}/{owner_id}",
            fname,
            raw_bytes,
            image.content_type,
        )
        if supabase_url:
            public_url = supabase_url
    return public_url


def _attach_queue_counts(
    db: Session, announcements: list[AppAnnouncement]
) -> list[dict]:
    if not announcements:
        return []
    ann_ids = [a.id for a in announcements]
    counts_rows = db.execute(
        select(AppPledge.announcement_id, func.count(AppPledge.id))
        .where(
            AppPledge.announcement_id.in_(ann_ids),
            AppPledge.status.in_(["pending", "accepted", "collected"]),
        )
        .group_by(AppPledge.announcement_id)
    ).all()
    count_map = {row[0]: int(row[1]) for row in counts_rows}

    result = []
    for a in announcements:
        result.append(
            {
                "id": a.id,
                "business_id": a.business_id,
                "business_name": a.business_name,
                "title": a.title,
                "category": a.category,
                "required_quantity": a.required_quantity,
                "unit": a.unit,
                "fulfilled_quantity": a.fulfilled_quantity,
                "description": a.description,
                "image_url": a.image_url,
                "offered_rate": a.offered_rate,
                "pickup_mode": a.pickup_mode,
                "urgency": a.urgency,
                "contact_name": a.contact_name,
                "phone": a.phone,
                "whatsapp_number": a.whatsapp_number,
                "address": a.address,
                "locality": a.locality,
                "status": a.status,
                "queue_count": count_map.get(a.id, 0),
                "created_at": a.created_at,
            }
        )
    return result


def _serialize_pledge(p: AppPledge, ann: AppAnnouncement | None) -> dict:
    return {
        "id": p.id,
        "announcement_id": p.announcement_id,
        "announcement_title": ann.title if ann else None,
        "announcement_unit": ann.unit if ann else None,
        "contributor_id": p.contributor_id,
        "contributor_name": p.contributor_name,
        "phone": p.phone,
        "quantity": p.quantity,
        "note": p.note,
        "photo_url": p.photo_url,
        "pickup_slot": p.pickup_slot,
        "actual_quantity": p.actual_quantity,
        "status": p.status,
        "created_at": p.created_at,
    }


@router.post("", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
async def create_announcement(
    title: str = Form(..., min_length=2, max_length=140),
    category: str = Form("Metal & Scrap", min_length=2, max_length=60),
    required_quantity: float = Form(..., gt=0),
    unit: str = Form("kg"),
    description: str = Form(..., min_length=2, max_length=1000),
    offered_rate: str | None = Form(default=None),
    pickup_mode: str = Form("both"),
    urgency: str = Form("standard"),
    contact_name: str = Form(..., min_length=2, max_length=80),
    phone: str = Form(..., min_length=4, max_length=30),
    whatsapp_number: str = Form(..., min_length=4, max_length=30),
    address: str = Form(..., min_length=2, max_length=400),
    locality: str = Form(..., min_length=2, max_length=100),
    image: UploadFile | None = File(default=None),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role != "business":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only business accounts can post bulk material announcements",
        )
    if unit not in ("kg", "tons", "units", "liters"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid unit")
    if pickup_mode not in ("pickup", "dropoff", "both"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid pickup_mode")
    if urgency not in ("urgent_48h", "standard", "ongoing"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid urgency")

    image_url = await _save_uploaded_image(image, "announcements", user.id)

    announcement = AppAnnouncement(
        business_id=user.id,
        business_name=user.username,
        title=title.strip(),
        category=category.strip(),
        required_quantity=round(required_quantity, 2),
        unit=unit,
        fulfilled_quantity=0.0,
        description=description.strip(),
        image_url=image_url,
        offered_rate=offered_rate.strip() if offered_rate and offered_rate.strip() else None,
        pickup_mode=pickup_mode,
        urgency=urgency,
        contact_name=contact_name.strip(),
        phone=phone.strip(),
        whatsapp_number=whatsapp_number.strip(),
        address=address.strip(),
        locality=locality.strip(),
        status="open",
    )
    db.add(announcement)
    db.commit()
    db.refresh(announcement)
    return _attach_queue_counts(db, [announcement])[0]


@router.get("/mine", response_model=list[AnnouncementOut])
def get_my_announcements(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(AppAnnouncement)
        .where(AppAnnouncement.business_id == user.id)
        .order_by(AppAnnouncement.created_at.desc())
    ).all()
    return _attach_queue_counts(db, rows)


@router.get("", response_model=list[AnnouncementOut])
def list_open_announcements(
    category: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    stmt = select(AppAnnouncement).where(AppAnnouncement.status == "open")
    if category and category != "All":
        stmt = stmt.where(AppAnnouncement.category == category)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                AppAnnouncement.title.ilike(pattern),
                AppAnnouncement.description.ilike(pattern),
                AppAnnouncement.locality.ilike(pattern),
            )
        )
    rows = db.scalars(stmt.order_by(AppAnnouncement.created_at.desc())).all()
    return _attach_queue_counts(db, rows)


@router.patch("/{announcement_id}/status", response_model=AnnouncementOut)
def update_announcement_status(
    announcement_id: str,
    body: AnnouncementStatusRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    announcement = db.get(AppAnnouncement, announcement_id)
    if not announcement:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )
    if announcement.business_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Not the announcement owner"
        )
    announcement.status = body.status
    db.commit()
    db.refresh(announcement)
    return _attach_queue_counts(db, [announcement])[0]


@router.delete("/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_announcement(
    announcement_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    announcement = db.get(AppAnnouncement, announcement_id)
    if not announcement:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )
    if announcement.business_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Not the announcement owner"
        )
    db.delete(announcement)
    db.commit()


@router.post(
    "/{announcement_id}/pledge",
    response_model=PledgeOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_pledge(
    announcement_id: str,
    background_tasks: BackgroundTasks,
    contributor_name: str = Form(..., min_length=2, max_length=80),
    phone: str = Form(..., min_length=6, max_length=30),
    quantity: float = Form(..., gt=0),
    note: str = Form(..., min_length=3, max_length=500),
    image: UploadFile | None = File(default=None),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    announcement = db.get(AppAnnouncement, announcement_id)
    if not announcement:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )
    if announcement.status != "open":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This announcement is no longer accepting contributions",
        )
    if announcement.business_id == user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot pledge to your own business announcement",
        )

    photo_url = await _save_uploaded_image(image, "pledges", user.id)

    # Starts as 'pending'; fulfilled_quantity updates only after business owner accepts.
    pledge = AppPledge(
        announcement_id=announcement_id,
        contributor_id=user.id,
        contributor_name=contributor_name.strip(),
        phone=phone.strip(),
        quantity=round(quantity, 2),
        note=note.strip(),
        photo_url=photo_url,
        status="pending",
    )
    db.add(pledge)
    db.commit()
    db.refresh(pledge)

    if is_n8n_pledge_configured():
        candidates = (
            announcement.whatsapp_number,
            announcement.phone,
            announcement.business_name,
        )
        target_wa = ""
        for raw_candidate in candidates:
            digits = normalize_whatsapp_digits(raw_candidate)
            if 10 <= len(digits) <= 15:
                target_wa = digits
                break
        if target_wa:
            webhook_payload = {
                "event": "business_request_pledge",
                "pledge_id": pledge.id,
                "announcement_id": announcement.id,
                "announcement_title": announcement.title,
                "announcement_category": announcement.category,
                "required_quantity": announcement.required_quantity,
                "unit": announcement.unit,
                "offered_rate": announcement.offered_rate,
                "business_name": announcement.business_name,
                "business_contact_name": announcement.contact_name,
                "business_whatsapp": target_wa,
                "business_phone": normalize_whatsapp_digits(announcement.phone) or target_wa,
                "business_locality": announcement.locality,
                "seller_id": user.id,
                "seller_name": pledge.contributor_name,
                "seller_phone": normalize_whatsapp_digits(pledge.phone),
                "seller_phone_display": pledge.phone,
                "offered_quantity": pledge.quantity,
                "note": pledge.note,
                "photo_url": pledge.photo_url,
                "status": pledge.status,
                "created_at": pledge.created_at.isoformat() if pledge.created_at else None,
            }
            background_tasks.add_task(trigger_n8n_pledge_webhook, webhook_payload)

    return _serialize_pledge(pledge, announcement)


@router.delete("/pledges/{pledge_id}", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_pending_pledge(
    pledge_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pledge = db.get(AppPledge, pledge_id)
    if not pledge:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contribution not found"
        )
    if pledge.contributor_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Not your contribution"
        )
    if pledge.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only pending contributions can be withdrawn",
        )
    db.delete(pledge)
    db.commit()


@router.get("/my-pledges", response_model=list[PledgeOut])
def get_my_pledges(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pledges = db.scalars(
        select(AppPledge)
        .where(AppPledge.contributor_id == user.id)
        .order_by(AppPledge.created_at.desc())
    ).all()
    ann_ids = list({p.announcement_id for p in pledges})
    ann_map = (
        {
            a.id: a
            for a in db.scalars(
                select(AppAnnouncement).where(AppAnnouncement.id.in_(ann_ids))
            ).all()
        }
        if ann_ids
        else {}
    )
    return [_serialize_pledge(p, ann_map.get(p.announcement_id)) for p in pledges]


@router.get("/business/pledges", response_model=list[PledgeOut])
def get_business_pledges(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_anns = db.scalars(
        select(AppAnnouncement).where(AppAnnouncement.business_id == user.id)
    ).all()
    if not my_anns:
        return []
    ann_map = {a.id: a for a in my_anns}
    pledges = db.scalars(
        select(AppPledge)
        .where(AppPledge.announcement_id.in_(list(ann_map.keys())))
        .order_by(AppPledge.created_at.desc())
    ).all()
    return [_serialize_pledge(p, ann_map.get(p.announcement_id)) for p in pledges]


@router.patch("/pledges/{pledge_id}", response_model=PledgeOut)
def respond_to_pledge(
    pledge_id: str,
    body: PledgeRespondRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pledge = db.get(AppPledge, pledge_id)
    if not pledge:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contribution not found"
        )
    announcement = db.get(AppAnnouncement, pledge.announcement_id)
    if not announcement or announcement.business_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Not the announcement owner"
        )

    prev_counted = pledge.status in ("accepted", "collected")
    prev_qty = (
        pledge.actual_quantity
        if pledge.actual_quantity is not None
        else pledge.quantity
    )
    next_counted = body.status in ("accepted", "collected")
    next_qty = (
        round(body.actual_quantity, 2)
        if (body.status == "collected" and body.actual_quantity is not None)
        else prev_qty
    )

    delta = (next_qty if next_counted else 0.0) - (prev_qty if prev_counted else 0.0)
    announcement.fulfilled_quantity = max(
        0.0, round(announcement.fulfilled_quantity + delta, 2)
    )

    if body.pickup_slot is not None and body.pickup_slot.strip():
        pledge.pickup_slot = body.pickup_slot.strip()
    if body.status == "collected" and body.actual_quantity is not None:
        pledge.actual_quantity = round(body.actual_quantity, 2)

    pledge.status = body.status
    if (
        announcement.fulfilled_quantity >= announcement.required_quantity
        and announcement.status == "open"
    ):
        announcement.status = "fulfilled"

    db.commit()
    db.refresh(pledge)
    return _serialize_pledge(pledge, announcement)


@router.get("/{announcement_id}/pledges", response_model=list[PledgeOut])
def get_announcement_pledges(
    announcement_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    announcement = db.get(AppAnnouncement, announcement_id)
    if not announcement:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found"
        )
    if announcement.business_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Not the announcement owner"
        )
    pledges = db.scalars(
        select(AppPledge)
        .where(AppPledge.announcement_id == announcement_id)
        .order_by(AppPledge.created_at.desc())
    ).all()
    return [_serialize_pledge(p, announcement) for p in pledges]
