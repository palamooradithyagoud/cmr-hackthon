from datetime import datetime, timezone
from typing import Literal
from pydantic import BaseModel, Field, field_validator


def _ensure_utc(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=60)
    role: Literal["user", "business"] = "user"


class UserOut(BaseModel):
    id: str
    username: str
    role: Literal["user", "business"]


class LoginResponse(BaseModel):
    access_token: str
    user: UserOut


class ItemOut(BaseModel):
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
