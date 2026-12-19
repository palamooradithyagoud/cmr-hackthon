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

export async function fetchDirectSaleItems(): Promise<SellItem[]> {
  const res = await fetch(`${API_BASE_URL}/api/items/direct-sale`);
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
