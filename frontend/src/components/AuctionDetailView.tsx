"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import {
  buyDirectSaleItem,
  deleteSellItem,
  fetchActiveAuctions,
  fetchDirectSaleItems,
  fetchItemBids,
  fetchItemOffers,
  fetchMyBids,
  fetchMyListings,
  loginWithUsername,
  placeBid,
  respondToOffer,
  simulateAuctionExpiry,
  stopAuctionEarly,
  submitNegotiationOffer,
  type BidRecord,
  type OfferRecord,
  type SellItem,
} from "@/lib/api";
import { getSession, saveSession, type AuthSession } from "@/lib/auth";
import { formatInr, formatTimeRemaining } from "@/lib/formatters";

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

  const loadItemAndBids = useCallback(
    async (activeSession: AuthSession | null) => {
      setLoading(true);
      setError(null);
      try {
        const [auctions, directSales, itemBids, itemOffers, myListings, myBids] =
          await Promise.all([
            fetchActiveAuctions(),
            fetchDirectSaleItems(),
            fetchItemBids(itemId).catch(() => [] as BidRecord[]),
            fetchItemOffers(itemId).catch(() => [] as OfferRecord[]),
            activeSession?.token
              ? fetchMyListings(activeSession.token).catch(() => [] as SellItem[])
              : Promise.resolve([] as SellItem[]),
            activeSession?.token
              ? fetchMyBids(activeSession.token).catch(() => [] as SellItem[])
              : Promise.resolve([] as SellItem[]),
          ]);

        const all = [...auctions, ...directSales, ...myListings, ...myBids];
        const found = all.find((x) => x.id === itemId) ?? null;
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

  useEffect(() => {
    const active = getSession();
    setSession(active);
    void loadItemAndBids(active);
  }, [loadItemAndBids]);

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
      const updated = await buyDirectSaleItem(active.token, item.id);
      setItem(updated);
      setSuccessMsg(`Order confirmed! Purchased for ${formatInr(updated.base_price)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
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
      setSuccessMsg(`Offer of ${formatInr(amount)} sent to seller.`);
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
          Auction Details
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
            Auction not found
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
          {/* Item Image */}
          <div className="relative overflow-hidden rounded-2xl border border-neutral-100 bg-neutral-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.image_url}
              alt={item.title}
              className="h-56 w-full object-cover"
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
                : item.status.replace("_", " ").toUpperCase()}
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

          {/* Price & Bid Summary */}
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-neutral-200/80 bg-neutral-50/70 p-3.5">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">
                {item.current_highest_bid !== null
                  ? "Current Bid"
                  : "Starting Price"}
              </p>
              <p className="mt-0.5 text-lg font-bold text-neutral-900">
                {formatInr(item.current_highest_bid ?? item.base_price)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">
                Activity
              </p>
              <p className="mt-0.5 text-sm font-semibold text-neutral-800">
                {item.bid_count} {item.bid_count === 1 ? "bid" : "bids"}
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
              className="mt-4 rounded-xl bg-[#63EDD3]/25 px-3.5 py-2.5 text-xs font-medium text-teal-950"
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
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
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
                                disabled={submitting}
                                onClick={() =>
                                  handleRespondOffer(offer.id, "accepted")
                                }
                                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() =>
                                  handleRespondOffer(offer.id, "rejected")
                                }
                                className="rounded-lg border border-neutral-200 px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50"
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
                  ? "Processing Checkout..."
                  : `Checkout & Buy Now · ${formatInr(item.base_price)}`}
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
            </div>
          )}

          {item.status === "sold" && (
            <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <p className="text-sm font-semibold text-emerald-900">
                {isWinner ? "Checkout Complete — You Won!" : "Auction Sold"}
              </p>
              <p className="mt-1 text-xs text-emerald-800">
                Final settled price:{" "}
                <span className="font-bold">
                  {formatInr(item.current_highest_bid ?? item.base_price)}
                </span>
              </p>
            </div>
          )}

          {/* Bid History */}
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
        </div>
      )}
    </motion.div>
  );
}
