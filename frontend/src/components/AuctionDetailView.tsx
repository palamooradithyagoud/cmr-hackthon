"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  deleteSellItem,
  fetchActiveAuctions,
  fetchDirectSaleItems,
  fetchItemBids,
  fetchItemById,
  fetchItemOffers,
  fetchMyBids,
  fetchMyListings,
  loginWithUsername,
  placeBid,
  recordItemView,
  respondToOffer,
  simulateAuctionExpiry,
  stopAuctionEarly,
  submitNegotiationOffer,
  type BidRecord,
  type OfferRecord,
  type SellItem,
} from "@/lib/api";
import { getSession, saveSession, type AuthSession } from "@/lib/auth";
import { getCachedItemById } from "@/lib/feedCache";
import { formatInr, formatTimeRemaining } from "@/lib/formatters";
import { CachedImg } from "@/components/CachedImg";

export function AuctionDetailView({ itemId }: { itemId: string }) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [item, setItem] = useState<SellItem | null>(null);
  const [bids, setBids] = useState<BidRecord[]>([]);
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [bidAmount, setBidAmount] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Interactive image zoom lightbox state
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const dragOriginRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);

  const loadItemAndBids = useCallback(
    async (activeSession: AuthSession | null) => {
      const hasCached = Boolean(getCachedItemById(itemId));
      if (!hasCached) setLoading(true);
      setError(null);
      try {
        const [directItem, itemBids, itemOffers] = await Promise.all([
          fetchItemById(itemId).catch(() => null),
          fetchItemBids(itemId).catch(() => [] as BidRecord[]),
          fetchItemOffers(itemId).catch(() => [] as OfferRecord[]),
        ]);

        let found = directItem;
        if (!found) {
          const [auctions, directSales, myListings, myBids] = await Promise.all([
            fetchActiveAuctions(),
            fetchDirectSaleItems(),
            activeSession?.token
              ? fetchMyListings(activeSession.token).catch(() => [] as SellItem[])
              : Promise.resolve([] as SellItem[]),
            activeSession?.token
              ? fetchMyBids(activeSession.token).catch(() => [] as SellItem[])
              : Promise.resolve([] as SellItem[]),
          ]);
          const all = [...auctions, ...directSales, ...myListings, ...myBids];
          found = all.find((x) => x.id === itemId) ?? null;
        }

        setItem(found);
        setBids(itemBids);
        setOffers(itemOffers);

        if (found) {
          const minBid =
            found.current_highest_bid !== null
              ? found.current_highest_bid + 100
              : found.base_price;
          setBidAmount(String(minBid));
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not load auction details."
        );
      } finally {
        setLoading(false);
      }
    },
    [itemId]
  );

  useLayoutEffect(() => {
    const cached = getCachedItemById(itemId);
    if (cached) {
      setItem(cached);
      const minBid =
        cached.current_highest_bid !== null
          ? cached.current_highest_bid + 100
          : cached.base_price;
      setBidAmount(String(minBid));
      setLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    const active = getSession();
    setSession(active);
    void loadItemAndBids(active);
    void recordItemView(itemId, active?.token);
  }, [itemId, loadItemAndBids]);

  const ensureSession = async (): Promise<AuthSession> => {
    if (session?.token) return session;
    const res = await loginWithUsername("buyer@angadi.app", "user");
    saveSession(res.access_token, res.user);
    const created = { token: res.access_token, user: res.user };
    setSession(created);
    return created;
  };

  const handlePlaceBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || submitting) return;
    setError(null);
    setSuccessMsg(null);

    const amount = Number(bidAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      setError("Enter a valid bid amount.");
      return;
    }

    setSubmitting(true);
    try {
      const active = await ensureSession();
      const updated = await placeBid(active.token, item.id, amount);
      setItem(updated);
      const nextBids = await fetchItemBids(item.id).catch(() => []);
      setBids(nextBids);
      setBidAmount(String(amount + 100));
      setSuccessMsg(`Bid placed at ${formatInr(amount)}! You lead this auction.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to place bid.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleBuyNow = async () => {
    if (!item || submitting) return;
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const active = await ensureSession();
      const buyInterestMsg = `I'm interested to buy "${item.title}" for ${formatInr(item.base_price)}.`;
      await submitNegotiationOffer(
        active.token,
        item.id,
        item.base_price,
        buyInterestMsg
      );
      const nextOffers = await fetchItemOffers(item.id).catch(() => []);
      setOffers(nextOffers);
      setSuccessMsg("Buy request sent to seller! Waiting for seller approval.");
      router.push(
        `/chats?item=${encodeURIComponent(item.id)}&buyer=${encodeURIComponent(active.user.id)}`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not send buy request."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleNegotiate = async () => {
    if (!item || submitting) return;
    const amount = Number(bidAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      setError("Enter a valid offer amount.");
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const active = await ensureSession();
      await submitNegotiationOffer(active.token, item.id, amount);
      const nextOffers = await fetchItemOffers(item.id).catch(() => []);
      setOffers(nextOffers);
      setSuccessMsg(`Offer of ${formatInr(amount)} sent! Opening chat...`);
      router.push(
        `/chats?item=${encodeURIComponent(item.id)}&buyer=${encodeURIComponent(active.user.id)}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send offer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespondOffer = async (
    offerId: string,
    action: "accepted" | "rejected"
  ) => {
    if (!item || !session?.token || submitting) return;
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const updated = await respondToOffer(session.token, offerId, action);
      setSuccessMsg(
        action === "accepted"
          ? `Accepted offer of ${formatInr(updated.amount)}! Item marked sold.`
          : `Rejected offer of ${formatInr(updated.amount)}.`
      );
      await loadItemAndBids(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not respond to offer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSellerAction = async (action: "stop" | "expire" | "delete") => {
    if (!item || !session?.token || submitting) return;
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      if (action === "delete") {
        await deleteSellItem(session.token, item.id);
        router.push("/my-auctions");
        return;
      }
      const updated =
        action === "stop"
          ? await stopAuctionEarly(session.token, item.id, "direct_sale")
          : await simulateAuctionExpiry(session.token, item.id);
      setItem(updated);
      setSuccessMsg(
        updated.status === "sold"
          ? "Auction settled and sold to highest bidder."
          : "Auction closed and moved to direct sale."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const isSeller = Boolean(session && item && session.user.id === item.seller_id);
  const isWinner = Boolean(
    session &&
      item &&
      item.status === "sold" &&
      item.highest_bidder_id === session.user.id
  );
  const isHighestBidder = Boolean(
    session &&
      item &&
      item.status === "auction" &&
      item.highest_bidder_id === session.user.id
  );

  const minNextBid = item
    ? item.current_highest_bid !== null
      ? item.current_highest_bid + 1
      : item.base_price
    : 0;

  return (
    <motion.div
      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22 }}
      className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col bg-white px-4 pt-4 pb-10 text-neutral-900 sm:border-x sm:border-neutral-100"
    >
      <header className="flex h-12 items-center justify-between">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Go back"
          className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-800 transition hover:bg-neutral-100"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <span className="text-[15px] font-semibold tracking-tight text-neutral-900">
          {item
            ? item.status === "auction"
              ? "Auction Details"
              : "Product Details"
            : "Item Details"}
        </span>

        <button
          type="button"
          onClick={() => router.push("/users")}
          className="text-xs font-medium text-neutral-500 hover:text-neutral-900"
        >
          Home
        </button>
      </header>

      {loading ? (
        <div className="mt-4 space-y-4">
          <div className="h-56 animate-pulse rounded-2xl bg-neutral-100" />
          <div className="h-6 w-48 animate-pulse rounded-full bg-neutral-100" />
          <div className="h-24 animate-pulse rounded-2xl bg-neutral-100" />
        </div>
      ) : !item ? (
        <div className="mt-10 rounded-2xl border border-neutral-200 p-6 text-center">
          <p className="text-sm font-medium text-neutral-800">
            Item not found
          </p>
          <button
            type="button"
            onClick={() => router.push("/users")}
            className="mt-4 rounded-xl bg-neutral-900 px-4 py-2 text-xs font-semibold text-white"
          >
            Back to Board
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-1 flex-col">
          {/* Item Image (tap to open full-screen zoom inspector) */}
          <div
            role="button"
            tabIndex={0}
            aria-label={`Zoom photo of ${item.title}`}
            onClick={() => {
              setZoomScale(1);
              setPanOffset({ x: 0, y: 0 });
              setZoomOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setZoomScale(1);
                setPanOffset({ x: 0, y: 0 });
                setZoomOpen(true);
              }
            }}
            className="group relative cursor-zoom-in overflow-hidden rounded-2xl border border-neutral-200/80 bg-neutral-50"
          >
            <CachedImg
              src={item.image_url}
              alt={item.title}
              className="h-64 w-full object-contain"
            />
            <span className="absolute left-3 top-3 rounded-lg bg-white/95 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-800 shadow-2xs">
              {item.category}
            </span>
            <span
              className={`absolute right-3 top-3 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                item.status === "auction"
                  ? "bg-[#FF827D] text-white"
                  : item.status === "sold"
                    ? "bg-emerald-600 text-white"
                    : "bg-neutral-900 text-white"
              }`}
            >
              {item.status === "auction"
                ? formatTimeRemaining(item.auction_ends_at)
                : item.status === "direct_sale"
                  ? "NEGOTIABLE"
                  : item.status.replace("_", " ").toUpperCase()}
            </span>
            <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-neutral-900/75 px-2.5 py-1 text-[10.5px] font-medium text-white backdrop-blur-xs">
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
                <line x1="11" y1="8" x2="11" y2="14" />
                <line x1="8" y1="11" x2="14" y2="11" />
              </svg>
              Tap to zoom
            </span>
          </div>

          {/* Title & Description */}
          <div className="mt-4">
            <h1 className="text-xl font-semibold tracking-tight text-neutral-900">
              {item.title}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">
              {item.description}
            </p>
          </div>

          {/* Price Summary (Auction vs Direct Sale Negotiation) */}
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-neutral-200/80 bg-neutral-50/70 p-3.5">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">
                {item.status === "auction"
                  ? item.current_highest_bid !== null
                    ? "Current Bid"
                    : "Starting Price"
                  : item.status === "sold"
                    ? "Final Price"
                    : "Asking Price"}
              </p>
              <p className="mt-0.5 text-lg font-bold text-neutral-900">
                {formatInr(
                  item.status === "auction"
                    ? (item.current_highest_bid ?? item.base_price)
                    : (item.current_highest_bid ?? item.base_price)
                )}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">
                {item.status === "auction" ? "Activity" : "Listing Type"}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-neutral-800">
                {item.status === "auction"
                  ? `${item.bid_count} ${item.bid_count === 1 ? "bid" : "bids"}`
                  : item.status === "sold"
                    ? "Sold"
                    : "Negotiable"}
              </p>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl bg-[#FF827D]/15 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {error}
            </p>
          )}

          {successMsg && (
            <p
              role="status"
              className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs font-medium text-neutral-900"
            >
              {successMsg}
            </p>
          )}

          {/* Action area based on role & item status */}
          {item.status === "auction" && !isSeller && (
            <form onSubmit={handlePlaceBid} className="mt-5 space-y-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="bid-input"
                  className="text-xs font-medium text-neutral-700"
                >
                  Your bid (min {formatInr(minNextBid)})
                </label>
                {isHighestBidder && (
                  <span className="rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-900">
                    Leading bid
                  </span>
                )}
              </div>

              <div className="flex gap-2">
                {[0, 100, 500, 1000].map((inc) => {
                  const preset =
                    (item.current_highest_bid ?? item.base_price) + inc;
                  return (
                    <button
                      key={inc}
                      type="button"
                      onClick={() => setBidAmount(String(preset))}
                      className="flex-1 rounded-xl border border-neutral-200 bg-white py-2 text-xs font-medium text-neutral-700 transition hover:border-neutral-400"
                    >
                      {inc === 0 ? "Min" : `+₹${inc}`}
                    </button>
                  );
                })}
              </div>

              <div className="relative flex items-center">
                <span className="pointer-events-none absolute left-3.5 text-sm font-semibold text-neutral-500">
                  ₹
                </span>
                <input
                  id="bid-input"
                  type="number"
                  step="any"
                  min={minNextBid}
                  value={bidAmount}
                  onChange={(e) => setBidAmount(e.target.value)}
                  className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 pl-8 pr-3.5 text-sm font-semibold text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className={`relative flex h-12 w-full items-center justify-center overflow-hidden rounded-xl text-sm font-semibold text-white transition active:scale-[0.99] ${
                  submitting
                    ? "cursor-wait bg-emerald-600"
                    : "bg-neutral-900 hover:bg-neutral-800"
                }`}
              >
                {submitting ? "Placing Bid..." : "Place Bid"}
              </button>
            </form>
          )}

          {item.status === "auction" && isSeller && (
            <div className="mt-5 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4">
              <p className="text-xs font-semibold text-neutral-800">
                You created this auction
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                Share or wait for other users to place bids, settle early, or delete:
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSellerAction("stop")}
                  className="flex-1 rounded-xl border border-neutral-200 bg-white py-2.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
                >
                  Stop
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSellerAction("expire")}
                  className="flex-1 rounded-xl bg-neutral-900 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800"
                >
                  Settle
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSellerAction("delete")}
                  className="rounded-xl border border-[#FF827D]/50 bg-white px-3.5 py-2.5 text-xs font-semibold text-red-600 hover:bg-[#FF827D]/10"
                >
                  Delete
                </button>
              </div>
            </div>
          )}

          {item.status !== "auction" && isSeller && (
            <div className="mt-4 space-y-3">
              {item.status === "direct_sale" && (
                <div className="rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    Negotiation Offers
                  </p>
                  {offers.filter((o) => o.status === "pending").length === 0 ? (
                    <p className="mt-1.5 text-xs text-neutral-500">
                      No pending buyer offers yet.
                    </p>
                  ) : (
                    <div className="mt-2.5 space-y-2">
                      {offers
                        .filter((o) => o.status === "pending")
                        .map((offer) => (
                          <div
                            key={offer.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs"
                          >
                            <span className="truncate text-neutral-700">
                              <strong className="text-neutral-900">
                                {offer.buyer_username}
                              </strong>{" "}
                              offered{" "}
                              <strong className="text-neutral-900">
                                {formatInr(offer.amount)}
                              </strong>
                            </span>
                            <div className="flex shrink-0 gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  router.push(
                                    `/chats?item=${encodeURIComponent(item.id)}&buyer=${encodeURIComponent(offer.buyer_id)}`
                                  )
                                }
                                className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50"
                              >
                                Chat
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() =>
                                  handleRespondOffer(offer.id, "accepted")
                                }
                                className="rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-neutral-800"
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() =>
                                  handleRespondOffer(offer.id, "rejected")
                                }
                                className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50"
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

              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSellerAction("delete")}
                className="flex h-11 w-full items-center justify-center rounded-xl border border-[#FF827D]/50 bg-white text-xs font-semibold text-red-600 transition hover:bg-[#FF827D]/10"
              >
                {submitting ? "Deleting..." : "Delete Listing"}
              </button>
            </div>
          )}

          {item.status === "direct_sale" && !isSeller && (
            <div className="mt-5 space-y-3">
              <button
                type="button"
                disabled={submitting}
                onClick={handleBuyNow}
                className={`flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold text-white transition active:scale-[0.99] ${
                  submitting
                    ? "cursor-wait bg-emerald-600"
                    : "bg-neutral-900 hover:bg-neutral-800"
                }`}
              >
                {submitting
                  ? "Sending Request..."
                  : `Checkout & Buy · ${formatInr(item.base_price)}`}
              </button>

              <div className="flex gap-2">
                <input
                  type="number"
                  value={bidAmount}
                  onChange={(e) => setBidAmount(e.target.value)}
                  placeholder="Offer amount"
                  className="h-11 flex-1 rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleNegotiate}
                  className="rounded-xl border border-neutral-200 bg-white px-4 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
                >
                  Make Offer
                </button>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const active = await ensureSession();
                  router.push(
                    `/chats?item=${encodeURIComponent(item.id)}&buyer=${encodeURIComponent(active.user.id)}`
                  );
                }}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white text-xs font-semibold text-neutral-900 transition hover:bg-neutral-50"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                Chat with Seller
              </button>
            </div>
          )}

          {item.status === "sold" && (
            <div className="mt-5 rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
              <p className="text-sm font-semibold text-neutral-900">
                {isWinner
                  ? bids.length > 0
                    ? "Auction Won — Confirmed!"
                    : "Purchase Confirmed — Seller Accepted!"
                  : "Item Sold"}
              </p>
              <p className="mt-1 text-xs text-neutral-600">
                Final settled price:{" "}
                <span className="font-bold text-neutral-900">
                  {formatInr(item.current_highest_bid ?? item.base_price)}
                </span>
              </p>
            </div>
          )}

          {/* Bid History (only shown for Auction listings) */}
          {item.status === "auction" && (
            <section className="mt-6">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Bid History ({bids.length})
              </h2>
              {bids.length === 0 ? (
                <p className="mt-2 text-xs text-neutral-400">
                  No bids yet. Be the first to bid!
                </p>
              ) : (
                <div className="mt-2.5 space-y-2">
                  {bids.map((b, idx) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between rounded-xl border border-neutral-100 bg-neutral-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <span className="font-medium text-neutral-700">
                        {session && b.bidder_id === session.user.id
                          ? "You"
                          : `Bidder #${b.bidder_id.slice(0, 6)}`}
                        {idx === 0 && (
                          <span className="ml-2 rounded-full bg-neutral-900 px-2 py-0.5 text-[10px] font-semibold text-white">
                            Top
                          </span>
                        )}
                      </span>
                      <span className="font-bold text-neutral-900">
                        {formatInr(b.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Interactive Product Image Zoom Modal */}
      <AnimatePresence>
        {zoomOpen && item && (
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col bg-neutral-950/95 text-white select-none"
          >
            {/* Top Zoom Controls */}
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.max(1, Number((zoomScale - 0.5).toFixed(1)));
                    setZoomScale(next);
                    if (next === 1) setPanOffset({ x: 0, y: 0 });
                  }}
                  aria-label="Zoom out"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-base font-bold hover:bg-white/20"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoomScale(1);
                    setPanOffset({ x: 0, y: 0 });
                  }}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
                >
                  {Math.round(zoomScale * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setZoomScale((z) => Math.min(4, Number((z + 0.5).toFixed(1))))
                  }
                  aria-label="Zoom in"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-base font-bold hover:bg-white/20"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                aria-label="Close zoom"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-lg font-semibold hover:bg-white/25"
              >
                ×
              </button>
            </div>

            {/* Interactive Zoomable & Pannable Image Viewport */}
            <div
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.35 : -0.35;
                setZoomScale((prev) => {
                  const next = Math.min(4, Math.max(1, Number((prev + delta).toFixed(2))));
                  if (next === 1) setPanOffset({ x: 0, y: 0 });
                  return next;
                });
              }}
              onPointerDown={(e) => {
                dragOriginRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  panX: panOffset.x,
                  panY: panOffset.y,
                  moved: false,
                };
              }}
              onPointerMove={(e) => {
                const origin = dragOriginRef.current;
                if (!origin || zoomScale <= 1) return;
                const dx = e.clientX - origin.x;
                const dy = e.clientY - origin.y;
                if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                  origin.moved = true;
                }
                setPanOffset({
                  x: origin.panX + dx,
                  y: origin.panY + dy,
                });
              }}
              onPointerUp={() => {
                const origin = dragOriginRef.current;
                dragOriginRef.current = null;
                if (origin && !origin.moved) {
                  if (zoomScale === 1) {
                    setZoomScale(2.5);
                  } else {
                    setZoomScale(1);
                    setPanOffset({ x: 0, y: 0 });
                  }
                }
              }}
              className="flex flex-1 touch-none items-center justify-center overflow-hidden p-4"
            >
              <CachedImg
                src={item.image_url}
                alt={item.title}
                draggable={false}
                style={{
                  transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoomScale})`,
                  transition: dragOriginRef.current
                    ? "none"
                    : "transform 160ms ease-out",
                }}
                className="max-h-full max-w-full cursor-grab object-contain active:cursor-grabbing"
              />
            </div>

            <p className="pb-4 text-center text-[11px] text-neutral-400">
              Tap image to toggle zoom · Drag to pan
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
