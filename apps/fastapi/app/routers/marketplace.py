from typing import Literal, Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from ..db import new_id, now_iso, store

router = APIRouter(prefix="/api/marketplace", tags=["marketplace"])


class CreateListingRequest(BaseModel):
    itemId: Optional[str] = None
    investigationId: Optional[str] = None
    listingType: Literal["RESALE", "DONATION", "EXCHANGE", "SURPLUS", "AUCTION"] = "AUCTION"
    title: str = Field(min_length=2, max_length=160)
    description: str = Field(min_length=2, max_length=2000)
    reservePrice: float = Field(default=0, ge=0)


class SubmitBidRequest(BaseModel):
    bidderName: str = Field(min_length=2, max_length=120)
    bidderType: Literal["BUYER", "RECYCLER", "REPAIRER", "COLLECTOR", "NGO"] = "BUYER"
    amount: float = Field(ge=0)
    transportCost: float = Field(default=0, ge=0)
    processingCost: float = Field(default=0, ge=0)
    notes: Optional[str] = None


class AcceptBidRequest(BaseModel):
    bidId: str
    userApproved: Literal[True]


@router.get("/stakeholders")
def list_stakeholders():
    return {"stakeholders": store.stakeholders}


@router.get("/listings")
def list_listings(investigationId: Optional[str] = Query(default=None)):
    items = list(store.listings.values())
    if investigationId:
        items = [l for l in items if l["investigationId"] == investigationId]
    items.sort(key=lambda x: x["createdAt"], reverse=True)
    return {"listings": items[:30]}


@router.post("/listings", status_code=201)
def create_listing(payload: CreateListingRequest):
    lid = new_id("lst_")
    listing = {
        "id": lid,
        "itemId": payload.itemId,
        "investigationId": payload.investigationId,
        "sellerId": "guest",
        "listingType": payload.listingType,
        "title": payload.title,
        "description": payload.description,
        "reservePrice": payload.reservePrice,
        "status": "ACTIVE",
        "createdAt": now_iso(),
        "bids": [],
    }
    store.listings[lid] = listing
    return {"listing": listing}


@router.post("/listings/{listing_id}/bids", status_code=201)
def submit_bid(listing_id: str, payload: SubmitBidRequest):
    listing = store.listings.get(listing_id)
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")
    if listing["status"] != "ACTIVE":
        raise HTTPException(status_code=400, detail="Listing is no longer accepting bids")

    net = round(payload.amount - payload.transportCost - payload.processingCost, 2)
    bid = {
        "id": new_id("bid_"),
        "listingId": listing_id,
        "bidderName": payload.bidderName,
        "bidderType": payload.bidderType,
        "amount": payload.amount,
        "transportCost": payload.transportCost,
        "processingCost": payload.processingCost,
        "netRecoveryValue": net,
        "notes": payload.notes,
        "status": "PENDING",
    }
    listing["bids"].append(bid)
    listing["bids"].sort(key=lambda b: b["netRecoveryValue"], reverse=True)
    return {"bid": bid, "listing": listing}


@router.post("/listings/{listing_id}/accept-bid")
def accept_bid(listing_id: str, payload: AcceptBidRequest):
    listing = store.listings.get(listing_id)
    if not listing:
        raise HTTPException(status_code=404, detail="Listing not found")

    target = next((b for b in listing["bids"] if b["id"] == payload.bidId), None)
    if not target:
        raise HTTPException(status_code=404, detail="Bid not found on this listing")

    for b in listing["bids"]:
        b["status"] = "ACCEPTED" if b["id"] == payload.bidId else "REJECTED"
    listing["status"] = "ACCEPTED"
    return {"listing": listing, "acceptedBidId": payload.bidId}
