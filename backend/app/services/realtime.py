import asyncio
import json
from collections import defaultdict
from typing import Dict, List

from sqlalchemy.orm import Session

from app.db import AppChatMessage, AppNotification


class RealtimeBroker:
    """In-memory per-user asyncio queue broker for SSE live notifications & chats."""

    def __init__(self) -> None:
        self._subscribers: Dict[str, List[asyncio.Queue[dict]]] = defaultdict(list)

    def subscribe(self, user_id: str) -> asyncio.Queue[dict]:
        q: asyncio.Queue[dict] = asyncio.Queue(maxsize=100)
        self._subscribers[user_id].append(q)
        return q

    def unsubscribe(self, user_id: str, q: asyncio.Queue[dict]) -> None:
        conns = self._subscribers.get(user_id)
        if not conns:
            return
        if q in conns:
            conns.remove(q)
        if not conns:
            self._subscribers.pop(user_id, None)

    def publish(self, user_id: str, event: str, data: dict) -> None:
        conns = self._subscribers.get(user_id)
        if not conns:
            return
        payload = {"event": event, "data": data}
        for q in list(conns):
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                try:
                    q.get_nowait()
                    q.put_nowait(payload)
                except Exception:
                    pass


broker = RealtimeBroker()


def push_notification(
    db: Session,
    *,
    user_id: str,
    actor_id: str | None,
    actor_username: str,
    item_id: str | None,
    item_title: str,
    notif_type: str,
    message: str,
    buyer_id: str | None = None,
) -> AppNotification:
    notif = AppNotification(
        user_id=user_id,
        actor_id=actor_id,
        actor_username=actor_username,
        item_id=item_id,
        item_title=item_title,
        notif_type=notif_type,
        message=message,
        buyer_id=buyer_id,
        is_read=False,
    )
    db.add(notif)
    db.flush()
    broker.publish(
        user_id,
        "notification",
        {
            "id": notif.id,
            "user_id": notif.user_id,
            "actor_id": notif.actor_id,
            "actor_username": notif.actor_username,
            "item_id": notif.item_id,
            "item_title": notif.item_title,
            "notif_type": notif.notif_type,
            "message": notif.message,
            "buyer_id": notif.buyer_id,
            "is_read": notif.is_read,
            "created_at": notif.created_at.isoformat() if notif.created_at else None,
        },
    )
    return notif


def push_chat_message(
    db: Session,
    *,
    item_id: str,
    seller_id: str,
    buyer_id: str,
    sender_id: str,
    sender_username: str,
    body: str,
    offer_amount: float | None = None,
    offer_id: str | None = None,
    offer_status: str | None = None,
) -> AppChatMessage:
    thread_key = f"{item_id}:{buyer_id}"
    msg = AppChatMessage(
        thread_key=thread_key,
        item_id=item_id,
        seller_id=seller_id,
        buyer_id=buyer_id,
        sender_id=sender_id,
        sender_username=sender_username,
        body=body,
        offer_amount=offer_amount,
        offer_id=offer_id,
        offer_status=offer_status,
    )
    db.add(msg)
    db.flush()
    event_data = {
        "id": msg.id,
        "thread_key": msg.thread_key,
        "item_id": msg.item_id,
        "seller_id": msg.seller_id,
        "buyer_id": msg.buyer_id,
        "sender_id": msg.sender_id,
        "sender_username": msg.sender_username,
        "body": msg.body,
        "offer_amount": msg.offer_amount,
        "offer_id": msg.offer_id,
        "offer_status": msg.offer_status,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
    }
    broker.publish(seller_id, "chat", event_data)
    if buyer_id != seller_id:
        broker.publish(buyer_id, "chat", event_data)
    return msg


def format_sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"
