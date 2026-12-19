"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import {
  deleteSellItem,
  fetchItemOffers,
  fetchMyBids,
  fetchMyListings,
  respondToOffer,
  simulateAuctionExpiry,
  stopAuctionEarly,
  type OfferRecord,
  type SellItem,
} from "@/lib/api";
import { getSession, type AuthSession } from "@/lib/auth";
import { formatInr, formatTimeRemaining } from "@/lib/formatters";

type Tab = "auctions" | "sale" | "bids";

export function MyAuctionsView() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [tab, setTab] = useState<Tab>("auctions");
  const [createdItems, setCreatedItems] = useState<SellItem[]>([]);
  const [bidItems, setBidItems] = useState<SellItem[]>([]);
  const [offersByItem, setOffersByItem] = useState<Record<string, OfferRecord[]>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [, setTick] = useState(0);

  // Live 1-second tick for auction countdowns
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadData = useCallback(async (token: string) => {
    setLoading(true);
    setError(null);
    try {
      const [listings, bids] = await Promise.all([
        fetchMyListings(token),
        fetchMyBids(token),
      ]);
      setCreatedItems(listings);
      setBidItems(bids);

      const directListings = listings.filter((i) => i.status === "direct_sale");
      if (directListings.length > 0) {
        const entries = await Promise.all(
          directListings.map(async (item) => {
            try {
              const offers = await fetchItemOffers(item.id);
              return [item.id, offers] as const;
            } catch {
              return [item.id, [] as OfferRecord[]] as const;
            }
          })
        );
        setOffersByItem(Object.fromEntries(entries));
      } else {
        setOffersByItem({});
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load your listings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const qTab = params.get("tab");
      if (qTab === "sale" || qTab === "bids" || qTab === "auctions") {
        setTab(qTab);
      }
    }
    const activeSession = getSession();
    setSession(activeSession);
    if (activeSession?.token) {
      void loadData(activeSession.token);
    } else {
      setLoading(false);
    }
  }, [loadData]);

  const handleStopAuction = async (
    itemId: string,
    zeroBidAction: "direct_sale" | "cancelled" = "direct_sale"
  ) => {
    if (!session?.token || busyId) return;
    setBusyId(itemId);
    setError(null);
    setNotice(null);
    try {
      const updated = await stopAuctionEarly(session.token, itemId, zeroBidAction);
      setNotice(
        updated.status === "sold"
          ? `Sold to highest bidder at ${formatInr(updated.current_highest_bid ?? updated.base_price)}.`
          : updated.status === "direct_sale"
            ? "Moved to Normal Sale."
            : "Auction cancelled."
      );
      await loadData(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update auction.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSimulateExpiry = async (itemId: string) => {
    if (!session?.token || busyId) return;
    setBusyId(itemId);
    setError(null);
    setNotice(null);
    try {
      const updated = await simulateAuctionExpiry(session.token, itemId);
      setNotice(
        updated.status === "sold"
          ? `24h ended: sold at ${formatInr(updated.current_highest_bid ?? updated.base_price)}.`
          : "24h ended with no bids: moved to Normal Sale."
      );
      await loadData(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to settle auction.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRespondOffer = async (
    offerId: string,
    action: "accepted" | "rejected"
  ) => {
    if (!session?.token || busyId) return;
    setBusyId(offerId);
    setError(null);
    setNotice(null);
    try {
      const updated = await respondToOffer(session.token, offerId, action);
      setNotice(
        action === "accepted"
          ? `Accepted offer of ${formatInr(updated.amount)}. Item sold!`
          : `Rejected offer of ${formatInr(updated.amount)}.`
      );
      await loadData(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not respond to offer.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAuction = async (itemId: string) => {
    if (!session?.token || busyId) return;
    setBusyId(itemId);
    setError(null);
    setNotice(null);
    try {
      await deleteSellItem(session.token, itemId);
      setCreatedItems((prev) => prev.filter((item) => item.id !== itemId));
      setNotice("Listing deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete listing.");
    } finally {
      setBusyId(null);
    }
  };

  const liveAuctions = createdItems.filter((i) => i.status === "auction");
  const saleAndSold = createdItems.filter(
    (i) => i.status === "direct_sale" || i.status === "sold" || i.status === "cancelled"
  );

  const items =
    tab === "auctions" ? liveAuctions : tab === "sale" ? saleAndSold : bidItems;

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
          onClick={() => router.push("/users")}
          aria-label="Back to home"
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

        <h1 className="text-[15px] font-semibold tracking-tight text-neutral-900">
          My Listings & Auctions
        </h1>

        <button
          type="button"
          onClick={() => router.push(tab === "sale" ? "/sale" : "/auction")}
          className="rounded-full bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800"
        >
          + New
        </button>
      </header>

      {/* 3-Tab Switcher */}
      <div className="mt-3 grid grid-cols-3 rounded-xl bg-neutral-100 p-1">
        {(
          [
            { id: "auctions", label: `Auctions (${liveAuctions.length})` },
            { id: "sale", label: `Sale / Sold (${saleAndSold.length})` },
            { id: "bids", label: `My Bids (${bidItems.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`h-9 rounded-lg text-[11.5px] font-semibold transition ${
              tab === t.id
                ? "bg-white text-neutral-900 shadow-2xs"
                : "text-neutral-500 hover:text-neutral-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <p className="mt-4 rounded-xl bg-[#FF827D]/15 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {error}
        </p>
      )}

      {notice && (
        <p className="mt-4 rounded-xl bg-[#63EDD3]/25 px-3.5 py-2.5 text-xs font-medium text-teal-950">
          {notice}
        </p>
      )}

      {!session ? (
        <div className="mt-10 rounded-2xl border border-neutral-200/80 bg-neutral-50/70 p-6 text-center">
          <p className="text-sm font-medium text-neutral-800">
            Sign in to view your listings and auctions
          </p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-4 rounded-xl bg-neutral-900 px-4 py-2.5 text-xs font-semibold text-white"
          >
            Go to Sign In
          </button>
        </div>
      ) : loading ? (
        <div className="mt-5 space-y-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl border border-neutral-100 bg-neutral-50"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-neutral-200 bg-neutral-50/50 p-7 text-center">
          <p className="text-sm font-medium text-neutral-800">
            {tab === "auctions"
              ? "No live auctions right now"
              : tab === "sale"
                ? "No normal sale or sold listings yet"
                : "You haven't bid on any auctions yet"}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {tab === "bids"
              ? "Browse live auctions on the home board to place a bid."
              : "Tap + New to create an auction or normal sale listing."}
          </p>
          <button
            type="button"
            onClick={() =>
              router.push(
                tab === "bids"
                  ? "/users"
                  : tab === "sale"
                    ? "/sale"
                    : "/auction"
              )
            }
            className="mt-4 rounded-xl bg-neutral-900 px-4 py-2.5 text-xs font-semibold text-white"
          >
            {tab === "bids"
              ? "Browse Board"
              : tab === "sale"
                ? "Create Sale"
                : "Create Auction"}
          </button>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {items.map((item) => {
            const currentAmount = item.current_highest_bid ?? item.base_price;
            const hasBids =
              item.bid_count > 0 && item.current_highest_bid !== null;
            const isOwner = item.seller_id === session.user.id;
            const isWinner =
              item.status === "sold" &&
              item.highest_bidder_id === session.user.id;
            const isWinning =
              item.status === "auction" &&
              item.highest_bidder_id === session.user.id;
            const pendingOffers = (offersByItem[item.id] ?? []).filter(
              (o) => o.status === "pending"
            );

            return (
              <article
                key={item.id}
                className="rounded-2xl border border-neutral-200/80 bg-white p-3 shadow-[0_2px_12px_rgba(15,23,42,0.03)]"
              >
                <div
                  onClick={() => router.push(`/auction/${item.id}`)}
                  className="flex cursor-pointer gap-3"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.image_url}
                    alt={item.title}
                    className="h-20 w-20 shrink-0 rounded-xl border border-neutral-100 bg-neutral-100 object-cover"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-600">
                        {item.category}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          item.status === "auction"
                            ? "text-[#FF827D]"
                            : item.status === "sold"
                              ? "text-emerald-600"
                              : "text-neutral-600"
                        }`}
                      >
                        {item.status === "auction"
                          ? formatTimeRemaining(item.auction_ends_at)
                          : item.status === "direct_sale"
                            ? "NORMAL SALE"
                            : item.status.toUpperCase()}
                      </span>
                    </div>

                    <h2 className="mt-1 truncate text-sm font-semibold text-neutral-900">
                      {item.title}
                    </h2>

                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="text-neutral-500">
                        {item.status === "direct_sale"
                          ? `${pendingOffers.length} pending ${
                              pendingOffers.length === 1 ? "offer" : "offers"
                            }`
                          : `${item.bid_count} ${
                              item.bid_count === 1 ? "bid" : "bids"
                            }`}
                        {isWinning && " · Highest"}
                        {isWinner && " · Won"}
                      </span>
                      <span className="font-bold text-neutral-900">
                        {formatInr(currentAmount)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Incoming negotiation offers on seller's direct_sale items */}
                {tab !== "bids" &&
                  isOwner &&
                  item.status === "direct_sale" &&
                  pendingOffers.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-neutral-100 pt-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                        Negotiation Offers
                      </p>
                      {pendingOffers.map((offer) => (
                        <div
                          key={offer.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-neutral-100 bg-neutral-50/70 px-3 py-2 text-xs"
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
                              disabled={busyId === offer.id}
                              onClick={() =>
                                handleRespondOffer(offer.id, "accepted")
                              }
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              disabled={busyId === offer.id}
                              onClick={() =>
                                handleRespondOffer(offer.id, "rejected")
                              }
                              className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Owner controls */}
                {tab !== "bids" && isOwner && (
                  <div className="mt-3 space-y-2 border-t border-neutral-100 pt-2.5">
                    {item.status === "auction" && (
                      <div className="flex flex-wrap gap-2">
                        {hasBids ? (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleStopAuction(item.id)}
                            className="flex-1 rounded-xl bg-neutral-900 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50"
                          >
                            {busyId === item.id
                              ? "Updating..."
                              : `Stop & Sell (${formatInr(
                                  item.current_highest_bid ?? item.base_price
                                )})`}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() =>
                                handleStopAuction(item.id, "direct_sale")
                              }
                              className="flex-1 rounded-xl border border-neutral-200 py-2 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50 disabled:opacity-50"
                            >
                              Move to Sale
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() =>
                                handleStopAuction(item.id, "cancelled")
                              }
                              className="rounded-xl border border-neutral-200 px-3 py-2 text-xs font-semibold text-neutral-600 transition hover:bg-neutral-50 disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleSimulateExpiry(item.id)}
                          className="rounded-xl border border-neutral-200 px-3 py-2 text-xs font-medium text-neutral-600 transition hover:bg-neutral-50 disabled:opacity-50"
                        >
                          End 24h
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleDeleteAuction(item.id)}
                      className="flex w-full items-center justify-center rounded-xl border border-[#FF827D]/50 py-2 text-xs font-semibold text-red-600 transition hover:bg-[#FF827D]/10 disabled:opacity-50"
                    >
                      {busyId === item.id ? "Deleting..." : "Delete Listing"}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}
