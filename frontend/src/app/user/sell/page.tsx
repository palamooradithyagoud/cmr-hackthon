"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Gavel,
  ImagePlus,
  Loader2,
  Package,
  Recycle,
  Store,
  Timer,
  XCircle,
} from "lucide-react";
import {
  createSellItem,
  fetchDirectSaleItems,
  fetchItemOffers,
  fetchMyListings,
  type OfferRecord,
  respondToOffer,
  type SellItem,
  simulateAuctionExpiry,
  stopAuctionEarly,
} from "@/lib/api";
import { getSession } from "@/lib/auth";

const CATEGORIES = [
  "Electronics",
  "Home Appliances",
  "Furniture",
  "Metal & Scrap",
  "Plastic & Paper",
  "General",
];

function formatTimeLeft(endsAtIso: string, nowMs: number): string {
  if (nowMs === 0) return "Calculating...";
  const diff = new Date(endsAtIso).getTime() - nowMs;
  if (diff <= 0) return "Ended";
  const hrs = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const secs = Math.floor((diff % (1000 * 60)) / 1000);
  return `${hrs}h ${mins}m ${secs}s`;
}

export default function SellWithAuctionPage() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [myListings, setMyListings] = useState<SellItem[]>([]);
  const [directSaleList, setDirectSaleList] = useState<SellItem[]>([]);
  const [offersByItem, setOffersByItem] = useState<Record<string, OfferRecord[]>>({});
  const [loadingItems, setLoadingItems] = useState(false);

  const [activeTab, setActiveTab] = useState<
    "auctions" | "direct_sale" | "sold"
  >("auctions");

  // Form state
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [description, setDescription] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionItemId, setActionItemId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);

  // Tick every second for 24h countdown timers
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadData = useCallback(async (accessToken: string) => {
    setLoadingItems(true);
    try {
      const [mine, direct] = await Promise.all([
        fetchMyListings(accessToken),
        fetchDirectSaleItems(),
      ]);
      setMyListings(mine);
      setDirectSaleList(direct);

      const offerEntries = await Promise.all(
        direct.map(async (item) => {
          try {
            const offers = await fetchItemOffers(item.id);
            return [item.id, offers] as const;
          } catch {
            return [item.id, [] as OfferRecord[]] as const;
          }
        })
      );
      setOffersByItem(Object.fromEntries(offerEntries));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load listings."
      );
    } finally {
      setLoadingItems(false);
    }
  }, []);

  useEffect(() => {
    const session = getSession();
    if (!session) {
      router.replace("/login?role=user");
      return;
    }
    setToken(session.token);
    setUserId(session.user.id);
    setLoadingAuth(false);
    void loadData(session.token);
  }, [router, loadData]);

  function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    setImageFile(file);
    if (file) {
      setImagePreview(URL.createObjectURL(file));
    } else {
      setImagePreview(null);
    }
  }

  async function handleCreateListing(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setSuccess(null);

    if (!imageFile) {
      setError("Please upload a photo of the item you want to sell.");
      return;
    }

    const price = parseFloat(basePrice);
    if (Number.isNaN(price) || price <= 0) {
      setError("Please enter a valid base price greater than 0.");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("category", category);
      formData.append("description", description.trim());
      formData.append("base_price", String(price));
      formData.append("image", imageFile);

      await createSellItem(token, formData);

      setTitle("");
      setDescription("");
      setBasePrice("");
      setImageFile(null);
      setImagePreview(null);
      setSuccess(
        "Item listed! Your 24-hour auction is now live. You can stop the bid anytime to sell at the highest offer."
      );
      setActiveTab("auctions");
      await loadData(token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create listing."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStopBid(
    itemId: string,
    zeroBidAction: "direct_sale" | "cancelled" = "direct_sale"
  ) {
    if (!token) return;
    setError(null);
    setSuccess(null);
    setActionItemId(itemId);
    try {
      const updated = await stopAuctionEarly(token, itemId, zeroBidAction);
      if (updated.status === "sold") {
        setSuccess(
          `Auction stopped! Sold to highest bidder for ₹${updated.current_highest_bid}.`
        );
        setActiveTab("sold");
      } else if (updated.status === "direct_sale") {
        setSuccess("Item moved to the Normal Sale list.");
        setActiveTab("direct_sale");
      } else {
        setSuccess("Auction cancelled.");
      }
      await loadData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setActionItemId(null);
    }
  }

  async function handleRespondOffer(
    offerId: string,
    action: "accepted" | "rejected"
  ) {
    if (!token) return;
    setError(null);
    setSuccess(null);
    try {
      const updated = await respondToOffer(token, offerId, action);
      setSuccess(
        action === "accepted"
          ? `Offer of ₹${updated.amount} accepted! Item marked as sold.`
          : `Offer of ₹${updated.amount} rejected.`
      );
      await loadData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to respond.");
    }
  }

  async function handleSimulateExpiry(itemId: string) {
    if (!token) return;
    setError(null);
    setSuccess(null);
    setActionItemId(itemId);
    try {
      const updated = await simulateAuctionExpiry(token, itemId);
      if (updated.status === "sold") {
        setSuccess(
          `24h ended with bids: confirmed & sold at ₹${updated.current_highest_bid}!`
        );
        setActiveTab("sold");
      } else {
        setSuccess(
          "24h ended with no bids: item moved to the Normal Sale list."
        );
        setActiveTab("direct_sale");
      }
      await loadData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation failed.");
    } finally {
      setActionItemId(null);
    }
  }

  if (loadingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading Sell with Auction...
      </div>
    );
  }

  const activeAuctions = myListings.filter((i) => i.status === "auction");
  const soldItems = myListings.filter((i) => i.status === "sold");
  const displayedItems =
    activeTab === "auctions"
      ? activeAuctions
      : activeTab === "sold"
      ? soldItems
      : directSaleList;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <Link
              href="/user/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Dashboard
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
                <Recycle className="h-4 w-4" />
              </div>
              <span className="text-base font-bold tracking-tight">
                Sell with Auction
              </span>
            </div>
          </div>

          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            24h Smart Auction
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {/* Symmetric 3-Column Stats Bar */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                My Live Auctions
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {activeAuctions.length}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Gavel className="h-5 w-5" />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Normal Sale List
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {directSaleList.length}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Store className="h-5 w-5" />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Confirmed & Sold
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {soldItems.length}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
              <Package className="h-5 w-5" />
            </div>
          </div>
        </div>

        {/* Alerts */}
        {error && (
          <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {/* Symmetric Main Grid: Upload Form (5 cols) + Listings (7 cols) */}
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left: Create Auction Form */}
          <section className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">
                List an Item for Auction
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Runs for 24 hours. Stop anytime to sell at the highest bid, or
                let it auto-move to Normal Sale if no bids arrive.
              </p>

              <form onSubmit={handleCreateListing} className="mt-5 space-y-4">
                {/* Image Upload */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Item Photo
                  </label>
                  <label className="mt-1.5 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4 text-center transition hover:border-emerald-400 hover:bg-emerald-50/40">
                    {imagePreview ? (
                      <img
                        src={imagePreview}
                        alt="Preview"
                        className="h-40 w-full rounded-lg object-cover"
                      />
                    ) : (
                      <div className="py-5">
                        <ImagePlus className="mx-auto h-8 w-8 text-slate-400" />
                        <p className="mt-2 text-xs font-medium text-slate-600">
                          Click to upload JPG, PNG, or WEBP (max 5 MB)
                        </p>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleImageChange}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Title & Category (Symmetric 2-Column Row) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Item Title
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. LG Mini Fridge"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Category
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    >
                      {CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Short Description
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Condition, age, or material details..."
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                {/* Base Price */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Base Price (Starting Bid in ₹)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={basePrice}
                    onChange={(e) => setBasePrice(e.target.value)}
                    placeholder="500"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Start 24-Hour Auction
                </button>
              </form>
            </div>
          </section>

          {/* Right: Listings & Tabs */}
          <section className="lg:col-span-7">
            {/* Symmetric 3-Tab Switcher */}
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
              <button
                type="button"
                onClick={() => setActiveTab("auctions")}
                className={`rounded-xl py-2.5 text-xs font-semibold transition sm:text-sm ${
                  activeTab === "auctions"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                My Auctions ({activeAuctions.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("direct_sale")}
                className={`rounded-xl py-2.5 text-xs font-semibold transition sm:text-sm ${
                  activeTab === "direct_sale"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                Normal Sale ({directSaleList.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("sold")}
                className={`rounded-xl py-2.5 text-xs font-semibold transition sm:text-sm ${
                  activeTab === "sold"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                Sold ({soldItems.length})
              </button>
            </div>

            {/* Items Grid */}
            {loadingItems ? (
              <div className="mt-8 flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-sm text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading items...
              </div>
            ) : displayedItems.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
                <p className="text-sm font-medium text-slate-600">
                  {activeTab === "auctions"
                    ? "No active auctions yet. List an item on the left to start!"
                    : activeTab === "direct_sale"
                    ? "No items in the Normal Sale list yet. Unbid auctions appear here after 24 hours."
                    : "No sold items yet."}
                </p>
              </div>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
                {displayedItems.map((item) => {
                  const isOwner = item.seller_id === userId;
                  const isBusy = actionItemId === item.id;
                  const hasBids =
                    item.bid_count > 0 && item.current_highest_bid !== null;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                    >
                      <div>
                        <div className="relative h-44 w-full bg-slate-100">
                          <img
                            src={item.image_url}
                            alt={item.title}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-700 backdrop-blur">
                            {item.category}
                          </span>
                          <span
                            className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                              item.status === "auction"
                                ? "bg-emerald-600 text-white"
                                : item.status === "direct_sale"
                                ? "bg-amber-500 text-white"
                                : "bg-slate-800 text-white"
                            }`}
                          >
                            {item.status === "auction"
                              ? "Live Auction"
                              : item.status === "direct_sale"
                              ? "Normal Sale"
                              : "Sold"}
                          </span>
                        </div>

                        <div className="p-5">
                          <h3 className="text-base font-bold text-slate-900">
                            {item.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                            {item.description}
                          </p>

                          {/* Symmetric Price & Bid Box */}
                          <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
                            <div>
                              <p className="text-[11px] font-medium text-slate-500">
                                Base Price
                              </p>
                              <p className="text-sm font-bold text-slate-900">
                                ₹{item.base_price}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] font-medium text-slate-500">
                                {hasBids
                                  ? `Highest Bid (${item.bid_count})`
                                  : "Bids"}
                              </p>
                              <p className="text-sm font-bold text-emerald-700">
                                {hasBids
                                  ? `₹${item.current_highest_bid}`
                                  : "No bids yet"}
                              </p>
                            </div>
                          </div>

                          {item.status === "auction" && (
                            <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                              <Clock className="h-3.5 w-3.5 text-emerald-600" />
                              <span>
                                Ends in:{" "}
                                {formatTimeLeft(item.auction_ends_at, nowMs)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Owner Controls */}
                      {item.status === "auction" && isOwner && (
                        <div className="space-y-2 border-t border-slate-100 bg-slate-50/70 p-4">
                          {hasBids ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleStopBid(item.id)}
                              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Gavel className="h-3.5 w-3.5" />
                              )}
                              Stop Bid & Sell at ₹{item.current_highest_bid}
                            </button>
                          ) : (
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleStopBid(item.id, "direct_sale")
                                }
                                className="flex items-center justify-center gap-1 rounded-xl bg-amber-500 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-amber-600 disabled:opacity-60"
                              >
                                <Store className="h-3.5 w-3.5" />
                                Normal Sale
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleStopBid(item.id, "cancelled")
                                }
                                className="flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSimulateExpiry(item.id)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-60"
                          >
                            <Timer className="h-3 w-3" />
                            Demo: Simulate 24h End
                          </button>
                        </div>
                      )}

                      {item.status === "direct_sale" && isOwner && (
                        <div className="space-y-2 border-t border-slate-100 bg-slate-50/70 p-4">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            Negotiation Offers
                          </p>
                          {(offersByItem[item.id] || []).filter(
                            (o) => o.status === "pending"
                          ).length === 0 ? (
                            <p className="text-xs text-slate-500">
                              No pending offers yet.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {(offersByItem[item.id] || [])
                                .filter((o) => o.status === "pending")
                                .map((offer) => (
                                  <div
                                    key={offer.id}
                                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                                  >
                                    <span>
                                      <strong>{offer.buyer_username}</strong>{" "}
                                      offered <strong>₹{offer.amount}</strong>
                                    </span>
                                    <div className="flex gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRespondOffer(
                                            offer.id,
                                            "accepted"
                                          )
                                        }
                                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                      >
                                        Accept
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRespondOffer(
                                            offer.id,
                                            "rejected"
                                          )
                                        }
                                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  </div>
                                ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
