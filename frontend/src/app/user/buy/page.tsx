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
  History,
  Loader2,
  Recycle,
  Search,
  ShoppingBag,
  Store,
  Trophy,
} from "lucide-react";
import {
  type BidRecord,
  buyDirectSaleItem,
  fetchActiveAuctions,
  fetchDirectSaleItems,
  fetchItemBids,
  fetchMyBids,
  placeBid,
  type SellItem,
  submitNegotiationOffer,
} from "@/lib/api";
import { clearSession, getSession } from "@/lib/auth";

const CATEGORIES = [
  "All",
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

export default function BuyWithAuctionPage() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState<string>("User");
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [activeTab, setActiveTab] = useState<
    "auctions" | "direct_sale" | "my_bids"
  >("auctions");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");

  const [auctions, setAuctions] = useState<SellItem[]>([]);
  const [directSaleItems, setDirectSaleItems] = useState<SellItem[]>([]);
  const [myBids, setMyBids] = useState<SellItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);

  const [bidAmounts, setBidAmounts] = useState<Record<string, string>>({});
  const [offerAmounts, setOfferAmounts] = useState<Record<string, string>>({});
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [openHistoryId, setOpenHistoryId] = useState<string | null>(null);
  const [historyMap, setHistoryMap] = useState<Record<string, BidRecord[]>>({});

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadMarketplace = useCallback(
    async (accessToken: string, category: string, q: string) => {
      setLoadingItems(true);
      try {
        const [auctionData, directData, myBidData] = await Promise.all([
          fetchActiveAuctions(category, q),
          fetchDirectSaleItems(category, q),
          fetchMyBids(accessToken),
        ]);
        setAuctions(auctionData);
        setDirectSaleItems(directData);
        setMyBids(myBidData);

        // Pre-fill sensible default bid amounts
        const nextDefaults: Record<string, string> = {};
        for (const item of [...auctionData, ...myBidData]) {
          if (item.status === "auction") {
            const minNext =
              item.current_highest_bid !== null
                ? item.current_highest_bid + 10
                : item.base_price;
            nextDefaults[item.id] = String(minNext);
          }
        }
        setBidAmounts((prev) => ({ ...nextDefaults, ...prev }));
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load marketplace."
        );
      } finally {
        setLoadingItems(false);
      }
    },
    []
  );

  useEffect(() => {
    const session = getSession();
    if (!session) {
      router.replace("/login?role=user");
      return;
    }
    setToken(session.token);
    setUserId(session.user.id);
    setUsername(session.user.username);
    setLoadingAuth(false);
  }, [router]);

  useEffect(() => {
    if (!token) return;
    const handle = setTimeout(() => {
      void loadMarketplace(token, selectedCategory, searchQuery);
    }, 200);
    return () => clearTimeout(handle);
  }, [token, selectedCategory, searchQuery, loadMarketplace]);

  async function handlePlaceBid(item: SellItem) {
    if (!token) return;
    setError(null);
    setSuccess(null);

    const amount = parseFloat(bidAmounts[item.id] || "");
    if (Number.isNaN(amount) || amount <= 0) {
      setError("Please enter a valid bid amount.");
      return;
    }

    if (item.current_highest_bid !== null) {
      if (amount <= item.current_highest_bid) {
        setError(
          `Your bid must be greater than the current highest bid (₹${item.current_highest_bid}).`
        );
        return;
      }
    } else if (amount < item.base_price) {
      setError(
        `First bid must be at least the base price (₹${item.base_price}).`
      );
      return;
    }

    setBusyItemId(item.id);
    try {
      const updated = await placeBid(token, item.id, amount);
      setSuccess(
        `Bid placed! You are now the highest bidder on "${updated.title}" at ₹${updated.current_highest_bid}.`
      );
      setBidAmounts((prev) => ({
        ...prev,
        [item.id]: String((updated.current_highest_bid || amount) + 10),
      }));
      await loadMarketplace(token, selectedCategory, searchQuery);
      if (openHistoryId === item.id) {
        const bids = await fetchItemBids(item.id);
        setHistoryMap((prev) => ({ ...prev, [item.id]: bids }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to place bid.");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleBuyNow(item: SellItem) {
    if (!token) return;
    setError(null);
    setSuccess(null);
    setBusyItemId(item.id);
    try {
      const updated = await buyDirectSaleItem(token, item.id);
      setSuccess(
        `Purchased "${updated.title}" for ₹${updated.base_price}! Check "My Bids & Buys".`
      );
      setActiveTab("my_bids");
      await loadMarketplace(token, selectedCategory, searchQuery);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Purchase failed.");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleNegotiate(item: SellItem) {
    if (!token) return;
    setError(null);
    setSuccess(null);

    const amount = parseFloat(offerAmounts[item.id] || "");
    if (Number.isNaN(amount) || amount <= 0) {
      setError("Please enter a valid best-price offer amount.");
      return;
    }

    setBusyItemId(item.id);
    try {
      await submitNegotiationOffer(token, item.id, amount);
      setSuccess(
        `Offer of ₹${amount} sent to the seller for "${item.title}"!`
      );
      setOfferAmounts((prev) => ({ ...prev, [item.id]: "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send offer.");
    } finally {
      setBusyItemId(null);
    }
  }

  async function toggleHistory(itemId: string) {
    if (openHistoryId === itemId) {
      setOpenHistoryId(null);
      return;
    }
    setOpenHistoryId(itemId);
    try {
      const bids = await fetchItemBids(itemId);
      setHistoryMap((prev) => ({ ...prev, [itemId]: bids }));
    } catch {
      // ignore
    }
  }

  if (loadingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading marketplace...
      </div>
    );
  }

  const displayedItems =
    activeTab === "auctions"
      ? auctions
      : activeTab === "direct_sale"
      ? directSaleItems
      : myBids;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Symmetric Header */}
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
                Buy with Auction
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                clearSession();
                router.push("/login?role=user");
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              User: {username} (Switch)
            </button>
            <Link
              href="/user/sell"
              className="rounded-lg bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
            >
              + Sell an Item
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {/* Symmetric 3-Column Stats Bar */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Live Auctions
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {auctions.length}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Gavel className="h-5 w-5" />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Normal Sale Items
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {directSaleItems.length}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Store className="h-5 w-5" />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                My Bids & Purchases
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {myBids.length}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
              <ShoppingBag className="h-5 w-5" />
            </div>
          </div>
        </div>

        {/* Symmetric Filter & Search Bar */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            {/* Category Pills */}
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    selectedCategory === cat
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative w-full md:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search items..."
                className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
          </div>
        </div>

        {/* Symmetric 3-Tab Switcher */}
        <div className="mt-6 grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
          <button
            type="button"
            onClick={() => setActiveTab("auctions")}
            className={`rounded-xl py-2.5 text-xs font-semibold transition sm:text-sm ${
              activeTab === "auctions"
                ? "bg-emerald-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Live Auctions ({auctions.length})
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
            Normal Sale ({directSaleItems.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("my_bids")}
            className={`rounded-xl py-2.5 text-xs font-semibold transition sm:text-sm ${
              activeTab === "my_bids"
                ? "bg-emerald-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            My Bids & Buys ({myBids.length})
          </button>
        </div>

        {/* Alerts */}
        {error && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {/* Symmetric 3-Column Card Grid */}
        {loadingItems ? (
          <div className="mt-8 flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading listings...
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <p className="text-sm font-medium text-slate-600">
              {activeTab === "auctions"
                ? "No live auctions match this filter right now."
                : activeTab === "direct_sale"
                ? "No items in the Normal Sale list match this filter."
                : "You haven't placed any bids or purchases yet."}
            </p>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {displayedItems.map((item) => {
              const isOwner = item.seller_id === userId;
              const isLeading = item.highest_bidder_id === userId;
              const isBusy = busyItemId === item.id;
              const hasBids =
                item.bid_count > 0 && item.current_highest_bid !== null;
              const bids = historyMap[item.id] || [];

              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md"
                >
                  <div>
                    <div className="relative h-48 w-full bg-slate-100">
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
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold text-slate-900">
                          {item.title}
                        </h3>
                        {isLeading && item.status === "auction" && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <Trophy className="h-3 w-3" />
                            Leading
                          </span>
                        )}
                        {!isLeading &&
                          activeTab === "my_bids" &&
                          item.status === "auction" && (
                            <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                              Outbid
                            </span>
                          )}
                      </div>

                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {item.description}
                      </p>

                      {/* Symmetric Price Box */}
                      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
                        <div>
                          <p className="text-[11px] font-medium text-slate-500">
                            {item.status === "direct_sale"
                              ? "Sale Price"
                              : "Base Price"}
                          </p>
                          <p className="text-sm font-bold text-slate-900">
                            ₹{item.base_price}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-medium text-slate-500">
                            {item.status === "direct_sale"
                              ? "Purchase Type"
                              : hasBids
                              ? `Highest Bid (${item.bid_count})`
                              : "Bids"}
                          </p>
                          <p className="text-sm font-bold text-emerald-700">
                            {item.status === "direct_sale"
                              ? "Instant Buy"
                              : hasBids
                              ? `₹${item.current_highest_bid}`
                              : "No bids yet"}
                          </p>
                        </div>
                      </div>

                      {item.status === "auction" && (
                        <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                          <span className="flex items-center gap-1.5 font-medium">
                            <Clock className="h-3.5 w-3.5 text-emerald-600" />
                            {formatTimeLeft(item.auction_ends_at, nowMs)}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleHistory(item.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                          >
                            <History className="h-3 w-3" />
                            {openHistoryId === item.id ? "Hide Bids" : "Bids"}
                          </button>
                        </div>
                      )}

                      {openHistoryId === item.id && (
                        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs">
                          {bids.length === 0 ? (
                            <p className="text-slate-500">No bids placed yet.</p>
                          ) : (
                            <ul className="space-y-1">
                              {bids.slice(0, 4).map((b, idx) => (
                                <li
                                  key={b.id}
                                  className="flex items-center justify-between"
                                >
                                  <span className="text-slate-600">
                                    #{idx + 1}{" "}
                                    {b.bidder_id === userId ? "(You)" : "Bidder"}
                                  </span>
                                  <span className="font-semibold text-slate-900">
                                    ₹{b.amount}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Footer Action */}
                  <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/70 p-4">
                    {isOwner && item.status !== "sold" && (
                      <p className="text-center text-[11px] font-medium text-slate-500">
                        Your listing (switch user above to bid/buy)
                      </p>
                    )}

                    {item.status === "auction" ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={
                            item.current_highest_bid !== null
                              ? item.current_highest_bid + 0.01
                              : item.base_price
                          }
                          step="1"
                          value={bidAmounts[item.id] || ""}
                          onChange={(e) =>
                            setBidAmounts((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-500"
                          placeholder={
                            item.current_highest_bid !== null
                              ? `> ₹${item.current_highest_bid}`
                              : `>= ₹${item.base_price}`
                          }
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePlaceBid(item)}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Gavel className="h-3.5 w-3.5" />
                          )}
                          Place Bid
                        </button>
                      </div>
                    ) : item.status === "direct_sale" ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleBuyNow(item)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-amber-600 disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShoppingBag className="h-3.5 w-3.5" />
                          )}
                          Buy Now at ₹{item.base_price}
                        </button>

                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={offerAmounts[item.id] || ""}
                            onChange={(e) =>
                              setOfferAmounts((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            placeholder="Best price (₹)"
                            className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-500"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleNegotiate(item)}
                            className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                          >
                            Negotiate
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-emerald-50 py-2 text-center text-xs font-semibold text-emerald-700">
                        {item.highest_bidder_id === userId
                          ? `Won / Purchased at ₹${item.current_highest_bid}`
                          : `Sold at ₹${item.current_highest_bid}`}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
