from datetime import datetime, timezone
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator


def _ensure_utc(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=60)
    role: Literal["user", "business"] = "user"
    password: str | None = Field(default=None, min_length=1, max_length=128)


class UserOut(BaseModel):
    id: str
    username: str
    role: Literal["user", "business"]
    full_name: str | None = None
    phone_verified: bool = False


class LoginResponse(BaseModel):
    access_token: str
    user: UserOut


class SignupRequestOtpIn(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    mobile_number: str = Field(..., min_length=8, max_length=30)
    password: str = Field(..., min_length=6, max_length=128)
    role: Literal["user", "business"] = "user"
    business_code: str | None = Field(default=None, max_length=60)


class SignupRequestOtpOut(BaseModel):
    challenge_id: str
    phone_e164: str
    bot_number: str
    bot_display: str
    delivery_method: Literal["outbound", "wa_me_fallback"]
    outbound_sent: bool
    wa_me_link: str
    verify_ref: str
    expires_at: datetime
    resend_cooldown_seconds: int = 45
    detail: str

    @field_validator("expires_at", mode="after")
    @classmethod
    def ensure_utc_expiry(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class SignupVerifyOtpIn(BaseModel):
    challenge_id: str = Field(..., min_length=10, max_length=64)
    otp_code: str = Field(..., min_length=4, max_length=12)


class SignupStatusOut(BaseModel):
    status: Literal["pending", "verified", "consumed", "expired"]
    access_token: str | None = None
    user: UserOut | None = None
    expires_at: datetime

    @field_validator("expires_at", mode="after")
    @classmethod
    def ensure_utc_status_expiry(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class WhatsAppWebhookIn(BaseModel):
    sender_digits: str = Field(..., min_length=8, max_length=25)
    message: str = Field(..., min_length=1, max_length=1000)


class ProfileUpdateIn(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    seller_id: str
    title: str
    description: str
    category: str
    condition: str = "Good"
    is_negotiable: bool = True
    image_url: str
    base_price: float
    current_highest_bid: float | None = None
    highest_bidder_id: str | None = None
    bid_count: int = 0
    status: Literal["auction", "sold", "direct_sale", "cancelled"]
    auction_ends_at: datetime
    sold_at: datetime | None = None
    created_at: datetime

    @field_validator("auction_ends_at", "sold_at", "created_at", mode="after")
    @classmethod
    def ensure_utc_dates(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class StopBidRequest(BaseModel):
    zero_bid_action: Literal["direct_sale", "cancelled"] = "direct_sale"


class PlaceBidRequest(BaseModel):
    amount: float = Field(..., gt=0)


class BidOut(BaseModel):
    id: str
    item_id: str
    bidder_id: str
    amount: float
    created_at: datetime

    @field_validator("created_at", mode="after")
    @classmethod
    def ensure_utc_bid_date(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class NegotiateRequest(BaseModel):
    amount: float = Field(..., gt=0)
    message: str | None = Field(default=None, max_length=500)


class OfferRespondRequest(BaseModel):
    action: Literal["accepted", "rejected"]


class UpdatePriceRequest(BaseModel):
    price: float = Field(..., gt=0)


class OfferOut(BaseModel):
    id: str
    item_id: str
    buyer_id: str
    buyer_username: str
    amount: float
    status: Literal["pending", "accepted", "rejected"]
    created_at: datetime

    @field_validator("created_at", mode="after")
    @classmethod
    def ensure_utc_offer_date(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class RepairShopOut(BaseModel):
    name: str
    address: str
    phone: str | None = None
    category: str
    distance_km: float
    google_maps_url: str


class RepairSearchResponse(BaseModel):
    item_name: str
    detected_service: str
    search_radius_km: int
    location_label: str
    shops: list[RepairShopOut]


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    actor_id: str | None = None
    actor_username: str
    item_id: str | None = None
    item_title: str
    notif_type: str
    message: str
    buyer_id: str | None = None
    is_read: bool
    created_at: datetime

    @field_validator("created_at", mode="after")
    @classmethod
    def ensure_utc_notif_date(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class NotificationsListResponse(BaseModel):
    unread_count: int
    notifications: list[NotificationOut]


class ChatMessageCreateRequest(BaseModel):
    body: str = Field(default="", max_length=1000)
    offer_amount: float | None = Field(default=None, gt=0)


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    thread_key: str
    item_id: str
    seller_id: str
    buyer_id: str
    sender_id: str
    sender_username: str
    body: str
    offer_amount: float | None = None
    offer_id: str | None = None
    offer_status: str | None = None
    created_at: datetime

    @field_validator("created_at", mode="after")
    @classmethod
    def ensure_utc_chat_date(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class ChatThreadOut(BaseModel):
    thread_key: str
    item_id: str
    item_title: str
    item_image_url: str
    item_base_price: float
    item_status: str
    seller_id: str
    seller_username: str
    buyer_id: str
    buyer_username: str
    counterparty_username: str
    last_message: str
    last_offer_amount: float | None = None
    last_offer_status: str | None = None
    updated_at: datetime

    @field_validator("updated_at", mode="after")
    @classmethod
    def ensure_utc_thread_date(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class ChatThreadDetailResponse(BaseModel):
    item: ItemOut
    seller_username: str
    buyer_username: str
    messages: list[ChatMessageOut]


class AnnouncementCreateRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=140)
    category: str = Field("Metal & Scrap", min_length=2, max_length=60)
    required_quantity: float = Field(..., gt=0)
    unit: Literal["kg", "tons", "units", "liters"] = "kg"
    description: str = Field(..., min_length=2, max_length=1000)
    offered_rate: str | None = Field(default=None, max_length=60)
    pickup_mode: Literal["pickup", "dropoff", "both"] = "both"
    urgency: Literal["urgent_48h", "standard", "ongoing"] = "standard"
    contact_name: str = Field(..., min_length=2, max_length=80)
    phone: str = Field(..., min_length=4, max_length=30)
    whatsapp_number: str = Field(..., min_length=4, max_length=30)
    address: str = Field(..., min_length=2, max_length=400)
    locality: str = Field(..., min_length=2, max_length=100)


class AnnouncementStatusRequest(BaseModel):
    status: Literal["open", "fulfilled", "closed"]


class AnnouncementOut(BaseModel):
    id: str
    business_id: str
    business_name: str
    title: str
    category: str
    required_quantity: float
    unit: str
    fulfilled_quantity: float
    description: str
    image_url: str | None = None
    offered_rate: str | None = None
    pickup_mode: str
    urgency: str
    contact_name: str
    phone: str
    whatsapp_number: str
    address: str
    locality: str
    status: Literal["open", "fulfilled", "closed"]
    queue_count: int = 0
    created_at: datetime

    @field_validator("created_at", mode="after")
    @classmethod
    def ensure_utc_announcement_date(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)


class PledgeCreateRequest(BaseModel):
    contributor_name: str = Field(..., min_length=2, max_length=80)
    phone: str = Field(..., min_length=6, max_length=30)
    quantity: float = Field(..., gt=0)
    note: str = Field(..., min_length=3, max_length=500)


class PledgeRespondRequest(BaseModel):
    status: Literal["accepted", "rejected", "collected"]
    pickup_slot: str | None = Field(default=None, max_length=120)
    actual_quantity: float | None = Field(default=None, gt=0)


class PledgeOut(BaseModel):
    id: str
    announcement_id: str
    announcement_title: str | None = None
    announcement_unit: str | None = None
    contributor_id: str
    contributor_name: str
    phone: str
    quantity: float
    note: str | None = None
    photo_url: str | None = None
    pickup_slot: str | None = None
    actual_quantity: float | None = None
    status: Literal["pending", "accepted", "collected", "rejected"]
    created_at: datetime

    @field_validator("created_at", mode="after")
    @classmethod
    def ensure_utc_pledge_date(cls, v: datetime | None) -> datetime | None:
        return _ensure_utc(v)
