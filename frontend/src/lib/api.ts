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
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      return data.detail
        .map((err: { loc?: unknown[]; msg?: string }) => {
          const field = Array.isArray(err.loc)
            ? String(err.loc[err.loc.length - 1] ?? "field")
            : "field";
          return `${field}: ${err.msg || "invalid value"}`;
        })
        .join(", ");
    }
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

// ==========================================
// Chitti AI Mode Types & Client Helpers
// ==========================================

export interface AiMediaDraft {
  filename: string;
  mimeType: string;
  base64Data: string;
}

export interface AiDetectedObject {
  name: string;
  category: string;
  estimatedQuantity: number;
  materials: string[];
  visibleDamage: string[];
  confidence: number;
}

export interface AiRepairDiagnostics {
  possibleFaults: string[];
  repairComplexity: string;
  diySafe: boolean;
  safeSteps: string[];
  estimatedPartsCostUsd: number;
  estimatedLabourCostUsd: number;
  qualifiedTechnicianRecommended: boolean;
  safetyPrecautions: string;
}

export interface AiMarketIntelligence {
  secondHandValueRangeUsd: string;
  replacementCostRangeUsd: string;
  recoverableMaterialValueUsd: string;
  demandLevel: string;
  estimatedTransportCostUsd: number;
  marketNotes: string;
}

export interface AiResearchReport {
  productSpecsSummary: string;
  repairDiagnostics: AiRepairDiagnostics;
  marketIntelligence: AiMarketIntelligence;
  localServiceTypes: string[];
  citations: Array<{ title: string; url: string; accessedAt: string }>;
  provider: string;
  groundingUsed: boolean;
}

export interface AiMatchedStakeholder {
  id: string;
  orgName: string;
  stakeholderType: string;
  acceptedMaterials: string[];
  locationLabel: string;
  lat: number;
  lng: number;
  distanceKm: number;
  serviceRadiusKm: number;
  verified: boolean;
  matchScore: number;
  matchReasons: string[];
}

export interface AiPathwayOption {
  pathway: string;
  label: string;
  feasible: boolean;
  score: number;
  estimatedGrossValue: number;
  estimatedCost: number;
  estimatedTransportCost: number;
  netRecoveryValue: number;
  co2AvoidedKg: number;
  rationale: string;
}

export interface AiDecisionRanking {
  recommendedPathway: string;
  repairVsReplaceVerdict: string;
  estimatedReplacementCost: number;
  pathways: AiPathwayOption[];
  explanation: string;
  uncertaintyNote: string;
}

export interface AiProposedAction {
  actionType: string;
  label: string;
  description: string;
}

export interface AiInvestigation {
  id: string;
  itemId: string;
  state: string;
  confidenceScore: number | null;
  recommendedPathway: string | null;
  decisionRankingJson: AiDecisionRanking | null;
  assumptionsJson: string[] | null;
  clarifyingQuestions: string[] | null;
  createdAt: string;
  item: {
    id: string;
    title: string;
    category: string | null;
    conditionGrade: string | null;
    quantity: number;
    mediaUrls: string[];
  };
  visionFactsJson: {
    summary: string;
    objects: AiDetectedObject[];
    primaryMaterials: string[];
    conditionGrade: string;
    conditionRationale: string;
    detectedFacts: string[];
    hazardFlags: string[];
    safetyNotice?: string | null;
    transcript?: string | null;
    researchReport?: AiResearchReport | null;
    matchedStakeholders?: AiMatchedStakeholder[];
    proposedActions?: AiProposedAction[];
  } | null;
  agentRuns?: Array<{
    id: string;
    stepName: string;
    status: string;
    durationMs?: number;
  }>;
  approvals?: Array<{
    id: string;
    actionType: string;
    status: string;
  }>;
}

export interface AiPulseResponse {
  indicators: {
    totalInvestigations: number;
    verifiedRecoveries: number;
    openCivicIssues: number;
    activeHotspots: number;
    activeBusinessDemands: number;
  };
  issues: Array<{
    id: string;
    issueType: string;
    description: string;
    locationLabel: string;
    lat: number;
    lng: number;
    status: string;
  }>;
  demands: Array<{
    id: string;
    businessName: string;
    materialCategory: string;
    quantityNeededKg: number;
    maxPricePerKg: number;
    locationLabel: string;
    lat: number;
    lng: number;
  }>;
  stakeholders: Array<{
    id: string;
    orgName: string;
    stakeholderType: string;
    locationLabel: string;
    lat: number;
    lng: number;
  }>;
}

export async function listAiInvestigations(): Promise<AiInvestigation[]> {
  const res = await fetch(`${API_BASE_URL}/api/ai/investigations`);
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  return data.investigations ?? [];
}

export async function getAiInvestigation(
  invId: string
): Promise<AiInvestigation> {
  const res = await fetch(`${API_BASE_URL}/api/ai/investigations/${invId}`);
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  return data.investigation;
}

export async function createAiInvestigation(payload: {
  title?: string;
  description?: string;
  media: AiMediaDraft[];
}): Promise<AiInvestigation> {
  const res = await fetch(`${API_BASE_URL}/api/ai/investigations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  return data.investigation;
}

export async function clarifyAiInvestigation(
  invId: string,
  answers: Array<{ question: string; answer: string }>
): Promise<AiInvestigation> {
  const res = await fetch(
    `${API_BASE_URL}/api/ai/investigations/${invId}/clarify`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    }
  );
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  return data.investigation;
}

export async function approveAiAction(
  invId: string,
  actionType: string,
  label: string
): Promise<AiInvestigation> {
  const res = await fetch(
    `${API_BASE_URL}/api/ai/investigations/${invId}/approve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionType, label }),
    }
  );
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  return data.investigation;
}

export async function fetchAiPulse(): Promise<AiPulseResponse> {
  const res = await fetch(`${API_BASE_URL}/api/ai/pulse`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function reportAiIssue(payload: {
  locationLabel: string;
  description: string;
  issueType?: "DUMPING" | "OVERFLOW" | "HAZARD" | "UNCOLLECTED";
}): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/ai/issues`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ issueType: "DUMPING", ...payload }),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function resolveAiIssue(issueId: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/ai/issues/${issueId}/resolve`, {
    method: "PATCH",
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export type AnnouncementStatus = "open" | "fulfilled" | "closed";
export type PickupMode = "pickup" | "dropoff" | "both";
export type UrgencyLevel = "urgent_48h" | "standard" | "ongoing";

export interface AnnouncementRecord {
  id: string;
  business_id: string;
  business_name: string;
  title: string;
  category: string;
  required_quantity: number;
  unit: string;
  fulfilled_quantity: number;
  description: string;
  image_url?: string | null;
  offered_rate: string | null;
  pickup_mode: PickupMode;
  urgency: UrgencyLevel;
  contact_name: string;
  phone: string;
  whatsapp_number: string;
  address: string;
  locality: string;
  status: AnnouncementStatus;
  queue_count?: number;
  created_at: string;
}

export interface AnnouncementCreatePayload {
  title: string;
  category: string;
  required_quantity: number;
  unit: "kg" | "tons" | "units" | "liters";
  description: string;
  offered_rate?: string | null;
  pickup_mode: PickupMode;
  urgency: UrgencyLevel;
  contact_name: string;
  phone: string;
  whatsapp_number: string;
  address: string;
  locality: string;
}

export async function createAnnouncement(
  token: string,
  formData: FormData
): Promise<AnnouncementRecord> {
  const res = await fetch(`${API_BASE_URL}/api/announcements`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchMyAnnouncements(
  token: string
): Promise<AnnouncementRecord[]> {
  const res = await fetch(`${API_BASE_URL}/api/announcements/mine`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function updateAnnouncementStatus(
  token: string,
  announcementId: string,
  status: AnnouncementStatus
): Promise<AnnouncementRecord> {
  const res = await fetch(
    `${API_BASE_URL}/api/announcements/${announcementId}/status`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status }),
    }
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function deleteAnnouncement(
  token: string,
  announcementId: string
): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/announcements/${announcementId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export interface PledgeRecord {
  id: string;
  announcement_id: string;
  announcement_title?: string | null;
  announcement_unit?: string | null;
  contributor_id: string;
  contributor_name: string;
  phone: string;
  quantity: number;
  note: string | null;
  photo_url?: string | null;
  pickup_slot?: string | null;
  actual_quantity?: number | null;
  status: "pending" | "accepted" | "collected" | "rejected";
  created_at: string;
}

export async function fetchOpenAnnouncements(
  category?: string,
  q?: string
): Promise<AnnouncementRecord[]> {
  const res = await fetch(
    `${API_BASE_URL}/api/announcements${buildFilterQuery(category, q)}`
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function createPledge(
  token: string,
  announcementId: string,
  formData: FormData
): Promise<PledgeRecord> {
  const res = await fetch(
    `${API_BASE_URL}/api/announcements/${announcementId}/pledge`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    }
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function withdrawPledge(
  token: string,
  pledgeId: string
): Promise<void> {
  const res = await fetch(
    `${API_BASE_URL}/api/announcements/pledges/${pledgeId}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) throw new Error(await parseError(res));
}

export async function fetchMyPledges(token: string): Promise<PledgeRecord[]> {
  const res = await fetch(`${API_BASE_URL}/api/announcements/my-pledges`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchAnnouncementPledges(
  token: string,
  announcementId: string
): Promise<PledgeRecord[]> {
  const res = await fetch(
    `${API_BASE_URL}/api/announcements/${announcementId}/pledges`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function fetchBusinessPledges(
  token: string
): Promise<PledgeRecord[]> {
  const res = await fetch(`${API_BASE_URL}/api/announcements/business/pledges`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function respondToPledge(
  token: string,
  pledgeId: string,
  status: "accepted" | "rejected" | "collected",
  pickupSlot?: string,
  actualQuantity?: number
): Promise<PledgeRecord> {
  const res = await fetch(
    `${API_BASE_URL}/api/announcements/pledges/${pledgeId}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status,
        pickup_slot: pickupSlot?.trim() || null,
        actual_quantity: actualQuantity ?? null,
      }),
    }
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}
