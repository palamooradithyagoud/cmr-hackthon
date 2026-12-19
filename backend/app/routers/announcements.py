from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, get_current_user
from app.db import AppAnnouncement, AppPledge, get_db
from app.schemas import (
    AnnouncementCreateRequest,
    AnnouncementOut,
    AnnouncementStatusRequest,
    PledgeCreateRequest,
    PledgeOut,
    PledgeRespondRequest,
)

router = APIRouter(prefix="/api/announcements", tags=["announcements"])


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
        "status": p.status,
        "created_at": p.created_at,
    }


@router.post("", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
def create_announcement(
    body: AnnouncementCreateRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role != "business":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only business accounts can post bulk material announcements",
        )

    announcement = AppAnnouncement(
        business_id=user.id,
        business_name=user.username,
        title=body.title.strip(),
        category=body.category.strip(),
        required_quantity=round(body.required_quantity, 2),
        unit=body.unit,
        fulfilled_quantity=0.0,
        description=body.description.strip(),
        offered_rate=body.offered_rate.strip() if body.offered_rate else None,
        pickup_mode=body.pickup_mode,
        urgency=body.urgency,
        contact_name=body.contact_name.strip(),
        phone=body.phone.strip(),
        whatsapp_number=body.whatsapp_number.strip(),
        address=body.address.strip(),
        locality=body.locality.strip(),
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
def create_pledge(
    announcement_id: str,
    body: PledgeCreateRequest,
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

    # Starts as 'pending'; fulfilled_quantity updates only after business owner accepts.
    pledge = AppPledge(
        announcement_id=announcement_id,
        contributor_id=user.id,
        contributor_name=body.contributor_name.strip(),
        phone=body.phone.strip(),
        quantity=round(body.quantity, 2),
        note=body.note.strip(),
        status="pending",
    )
    db.add(pledge)
    db.commit()
    db.refresh(pledge)
    return _serialize_pledge(pledge, announcement)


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
    next_counted = body.status in ("accepted", "collected")

    if not prev_counted and next_counted:
        announcement.fulfilled_quantity = round(
            announcement.fulfilled_quantity + pledge.quantity, 2
        )
    elif prev_counted and not next_counted:
        announcement.fulfilled_quantity = max(
            0.0, round(announcement.fulfilled_quantity - pledge.quantity, 2)
        )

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
