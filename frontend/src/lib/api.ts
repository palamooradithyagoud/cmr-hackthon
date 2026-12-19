import type { AuthUser, UserRole } from "@/lib/auth";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export type ItemStatus = "auction" | "sold" | "direct_sale" | "cancelled";

export interface SellItem {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  category: string;
  image_url: string;
  base_price: number;
  current_highest_bid: number | null;
  highest_bidder_id: string | null;
  bid_count: number;
  status: ItemStatus;
  auction_ends_at: string;
  sold_at: string | null;
  created_at: string;
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
  } catch {
    // ignore JSON parse failure
  }
  return `Request failed (${res.status})`;
}

export async function loginWithUsername(
  username: string,
  role: UserRole
): Promise<{ access_token: string; user: AuthUser }> {
  const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, role }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchMyListings(token: string): Promise<SellItem[]> {
  const res = await fetch(`${API_BASE_URL}/api/items/my-listings`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export interface BidRecord {
  id: string;
  item_id: string;
  bidder_id: string;
  amount: number;
  created_at: string;
}

export interface OfferRecord {
  id: string;
  item_id: string;
  buyer_id: string;
  buyer_username: string;
  amount: number;
  status: "pending" | "accepted" | "rejected";
  created_at: string;
}

export async function submitNegotiationOffer(
  token: string,
  itemId: string,
  amount: number
): Promise<OfferRecord> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}/negotiate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchItemOffers(itemId: string): Promise<OfferRecord[]> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}/offers`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function respondToOffer(
  token: string,
  offerId: string,
  action: "accepted" | "rejected"
): Promise<OfferRecord> {
  const res = await fetch(`${API_BASE_URL}/api/items/offers/${offerId}/respond`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

function buildFilterQuery(category?: string, q?: string): string {
  const params = new URLSearchParams();
  if (category && category !== "All") params.set("category", category);
  if (q && q.trim()) params.set("q", q.trim());
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchActiveAuctions(
  category?: string,
  q?: string
): Promise<SellItem[]> {
  const res = await fetch(
    `${API_BASE_URL}/api/items/auctions${buildFilterQuery(category, q)}`
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchDirectSaleItems(
  category?: string,
  q?: string
): Promise<SellItem[]> {
  const res = await fetch(
    `${API_BASE_URL}/api/items/direct-sale${buildFilterQuery(category, q)}`
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchMyBids(token: string): Promise<SellItem[]> {
  const res = await fetch(`${API_BASE_URL}/api/items/my-bids`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function placeBid(
  token: string,
  itemId: string,
  amount: number
): Promise<SellItem> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}/bid`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function buyDirectSaleItem(
  token: string,
  itemId: string
): Promise<SellItem> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}/buy`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchItemBids(itemId: string): Promise<BidRecord[]> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}/bids`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function createSellItem(
  token: string,
  formData: FormData
): Promise<SellItem> {
  const res = await fetch(`${API_BASE_URL}/api/items`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function stopAuctionEarly(
  token: string,
  itemId: string,
  zeroBidAction: "direct_sale" | "cancelled" = "direct_sale"
): Promise<SellItem> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}/stop-bid`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ zero_bid_action: zeroBidAction }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function simulateAuctionExpiry(
  token: string,
  itemId: string
): Promise<SellItem> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}/simulate-expiry`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function deleteSellItem(
  token: string,
  itemId: string
): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/items/${itemId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export interface RepairShop {
  name: string;
  address: string;
  phone: string | null;
  category: string;
  distance_km: number;
  google_maps_url: string;
}

export interface RepairSearchResult {
  item_name: string;
  detected_service: string;
  search_radius_km: number;
  location_label: string;
  shops: RepairShop[];
}

export async function findRepairShops(
  token: string,
  formData: FormData
): Promise<RepairSearchResult> {
  const res = await fetch(`${API_BASE_URL}/api/repair/find-shops`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}
