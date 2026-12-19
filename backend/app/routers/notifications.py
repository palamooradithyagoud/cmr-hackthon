import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth import CurrentUser, decode_token_user, get_current_user
from app.db import (
    AppChatMessage,
    AppItem,
    AppNotification,
    AppOffer,
    AppUser,
    get_db,
)
from app.schemas import (
    ChatMessageCreateRequest,
    ChatMessageOut,
    ChatThreadDetailResponse,
    ChatThreadOut,
    NotificationsListResponse,
)
from app.services.realtime import (
    broker,
    format_sse,
    push_chat_message,
    push_notification,
)

router = APIRouter(tags=["notifications-and-chats"])


@router.get("/api/notifications", response_model=NotificationsListResponse)
def list_notifications(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = db.scalars(
        select(AppNotification)
        .where(AppNotification.user_id == user.id)
        .order_by(AppNotification.created_at.desc())
        .limit(50)
    ).all()
    unread = sum(1 for n in items if not n.is_read)
    return NotificationsListResponse(unread_count=unread, notifications=items)


@router.post("/api/notifications/read-all")
def mark_all_notifications_read(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = db.scalars(
        select(AppNotification).where(
            AppNotification.user_id == user.id,
            AppNotification.is_read == False,  # noqa: E712
        )
    ).all()
    for n in items:
        n.is_read = True
    db.commit()
    return {"ok": True}


@router.post("/api/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    notif = db.get(AppNotification, notif_id)
    if not notif or notif.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    notif.is_read = True
    db.commit()
    return {"ok": True}


@router.get("/api/notifications/stream")
async def stream_notifications(token: str = Query(...)):
    user = decode_token_user(token)
    queue = broker.subscribe(user.id)

    async def event_generator():
        try:
            yield format_sse("connected", {"user_id": user.id})
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield format_sse(msg["event"], msg["data"])
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            broker.unsubscribe(user.id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/api/chats/threads", response_model=list[ChatThreadOut])
def list_chat_threads(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msgs = db.scalars(
        select(AppChatMessage)
        .where(or_(AppChatMessage.seller_id == user.id, AppChatMessage.buyer_id == user.id))
        .order_by(AppChatMessage.created_at.desc())
    ).all()

    latest_by_thread: dict[str, AppChatMessage] = {}
    for m in msgs:
        if m.thread_key not in latest_by_thread:
            latest_by_thread[m.thread_key] = m

    threads: list[ChatThreadOut] = []
    for key, last_msg in latest_by_thread.items():
        item = db.get(AppItem, last_msg.item_id)
        if not item:
            continue
        seller = db.get(AppUser, last_msg.seller_id)
        buyer = db.get(AppUser, last_msg.buyer_id)
        seller_name = seller.username if seller else "Seller"
        buyer_name = buyer.username if buyer else last_msg.sender_username
        counterparty = buyer_name if user.id == last_msg.seller_id else seller_name
        threads.append(
            ChatThreadOut(
                thread_key=key,
                item_id=item.id,
                item_title=item.title,
                item_image_url=item.image_url,
                item_base_price=item.base_price,
                item_status=item.status,
                seller_id=last_msg.seller_id,
                seller_username=seller_name,
                buyer_id=last_msg.buyer_id,
                buyer_username=buyer_name,
                counterparty_username=counterparty,
                last_message=last_msg.body,
                last_offer_amount=last_msg.offer_amount,
                last_offer_status=last_msg.offer_status,
                updated_at=last_msg.created_at,
            )
        )
    return threads


@router.get("/api/chats/{item_id}/{buyer_id}/messages", response_model=ChatThreadDetailResponse)
def get_chat_messages(
    item_id: str,
    buyer_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if user.id not in (item.seller_id, buyer_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not part of this chat")

    seller = db.get(AppUser, item.seller_id)
    buyer = db.get(AppUser, buyer_id)
    thread_key = f"{item_id}:{buyer_id}"
    msgs = db.scalars(
        select(AppChatMessage)
        .where(AppChatMessage.thread_key == thread_key)
        .order_by(AppChatMessage.created_at.asc())
    ).all()

    return ChatThreadDetailResponse(
        item=item,
        seller_username=seller.username if seller else "Seller",
        buyer_username=buyer.username if buyer else "Buyer",
        messages=msgs,
    )


@router.post(
    "/api/chats/{item_id}/{buyer_id}/messages",
    response_model=ChatMessageOut,
    status_code=status.HTTP_201_CREATED,
)
def send_chat_message(
    item_id: str,
    buyer_id: str,
    payload: ChatMessageCreateRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(AppItem, item_id)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if user.id not in (item.seller_id, buyer_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not part of this chat")

    text_body = payload.body.strip()
    if not text_body and payload.offer_amount is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message text or offer amount is required",
        )

    offer_id: str | None = None
    offer_status: str | None = None
    offer_amount = round(payload.offer_amount, 2) if payload.offer_amount is not None else None

    if offer_amount is not None and user.id == buyer_id and item.status == "direct_sale":
        offer = AppOffer(
            item_id=item.id,
            buyer_id=buyer_id,
            buyer_username=user.username,
            amount=offer_amount,
            status="pending",
        )
        db.add(offer)
        db.flush()
        offer_id = offer.id
        offer_status = "pending"
        if not text_body:
            text_body = f"Offered ₹{offer_amount:,.0f} for {item.title}"
    elif offer_amount is not None:
        if not text_body:
            text_body = f"Suggested price: ₹{offer_amount:,.0f}"

    msg = push_chat_message(
        db,
        item_id=item.id,
        seller_id=item.seller_id,
        buyer_id=buyer_id,
        sender_id=user.id,
        sender_username=user.username,
        body=text_body,
        offer_amount=offer_amount,
        offer_id=offer_id,
        offer_status=offer_status,
    )

    recipient_id = buyer_id if user.id == item.seller_id else item.seller_id
    if recipient_id != user.id:
        notif_type = "offer" if offer_amount is not None else "message"
        notif_msg = (
            f"{user.username} offered ₹{offer_amount:,.0f} for '{item.title}'"
            if offer_amount is not None
            else f"{user.username}: {text_body[:80]}"
        )
        push_notification(
            db,
            user_id=recipient_id,
            actor_id=user.id,
            actor_username=user.username,
            item_id=item.id,
            item_title=item.title,
            notif_type=notif_type,
            message=notif_msg,
            buyer_id=buyer_id,
        )

    db.commit()
    db.refresh(msg)
    return msg
