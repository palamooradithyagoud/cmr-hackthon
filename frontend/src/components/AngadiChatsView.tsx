"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchChatMessages,
  fetchChatThreads,
  fetchItemOffers,
  respondToOffer,
  sendChatMessage,
  type ChatMessageRecord,
  type ChatThreadDetailResult,
  type ChatThreadRecord,
  type OfferRecord,
} from "@/lib/api";
import { getSession, type AuthSession } from "@/lib/auth";
import { formatInr } from "@/lib/formatters";

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export interface AngadiChatsViewProps {
  initialItemId?: string | null;
  initialBuyerId?: string | null;
  realtimeTick?: number;
  onBack?: () => void;
}

export function AngadiChatsView({
  initialItemId = null,
  initialBuyerId = null,
  realtimeTick = 0,
  onBack,
}: AngadiChatsViewProps) {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [threads, setThreads] = useState<ChatThreadRecord[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);

  const [selectedThread, setSelectedThread] = useState<{
    itemId: string;
    buyerId: string;
  } | null>(
    initialItemId && initialBuyerId
      ? { itemId: initialItemId, buyerId: initialBuyerId }
      : null
  );
  const [detail, setDetail] = useState<ChatThreadDetailResult | null>(null);
  const [itemOffers, setItemOffers] = useState<OfferRecord[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [messageText, setMessageText] = useState("");
  const [showOfferInput, setShowOfferInput] = useState(false);
  const [offerInput, setOfferInput] = useState("");
  const [sending, setSending] = useState(false);
  const [actingOfferId, setActingOfferId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSession(getSession());
  }, []);

  useEffect(() => {
    if (initialItemId && initialBuyerId) {
      setSelectedThread({ itemId: initialItemId, buyerId: initialBuyerId });
    }
  }, [initialItemId, initialBuyerId]);

  const loadThreads = useCallback(async (token: string) => {
    try {
      const list = await fetchChatThreads(token);
      setThreads(list);
    } catch {
      // ignore transient error
    } finally {
      setLoadingThreads(false);
    }
  }, []);

  const loadMessages = useCallback(
    async (token: string, itemId: string, buyerId: string) => {
      try {
        const [res, offers] = await Promise.all([
          fetchChatMessages(token, itemId, buyerId),
          fetchItemOffers(itemId).catch(() => [] as OfferRecord[]),
        ]);
        setDetail(res);
        setItemOffers(offers);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not load conversation."
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!session?.token) {
      setLoadingThreads(false);
      return;
    }
    void loadThreads(session.token);
    if (selectedThread) {
      void loadMessages(
        session.token,
        selectedThread.itemId,
        selectedThread.buyerId
      );
    }
  }, [session?.token, selectedThread, realtimeTick, loadThreads, loadMessages]);

  useEffect(() => {
    if (!session?.token) return;
    const token = session.token;
    const timer = window.setInterval(() => {
      void loadThreads(token);
      if (selectedThread) {
        void loadMessages(token, selectedThread.itemId, selectedThread.buyerId);
      }
    }, 3500);
    return () => window.clearInterval(timer);
  }, [session?.token, selectedThread, loadThreads, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [detail?.messages.length]);

  const handleOpenThread = (itemId: string, buyerId: string) => {
    setError(null);
    setLoadingDetail(true);
    setSelectedThread({ itemId, buyerId });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !selectedThread || sending) return;
    const body = messageText.trim();
    const offerNum =
      showOfferInput && offerInput.trim() ? Number(offerInput) : undefined;
    if (!body && (!offerNum || Number.isNaN(offerNum) || offerNum <= 0)) {
      return;
    }

    setSending(true);
    setError(null);
    try {
      await sendChatMessage(
        session.token,
        selectedThread.itemId,
        selectedThread.buyerId,
        {
          body,
          offer_amount:
            offerNum && !Number.isNaN(offerNum) && offerNum > 0
              ? offerNum
              : undefined,
        }
      );
      setMessageText("");
      setOfferInput("");
      setShowOfferInput(false);
      await Promise.all([
        loadMessages(
          session.token,
          selectedThread.itemId,
          selectedThread.buyerId
        ),
        loadThreads(session.token),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  };

  const handleRespond = async (
    offerId: string,
    action: "accepted" | "rejected"
  ) => {
    if (!session?.token || !selectedThread || actingOfferId) return;
    setActingOfferId(offerId);
    setError(null);
    try {
      await respondToOffer(session.token, offerId, action);
      await Promise.all([
        loadMessages(
          session.token,
          selectedThread.itemId,
          selectedThread.buyerId
        ),
        loadThreads(session.token),
      ]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update offer status."
      );
    } finally {
      setActingOfferId(null);
    }
  };

  if (!session) {
    return (
      <div className="min-h-dvh bg-white px-4 py-4">
        <header className="flex h-12 items-center">
          <button
            type="button"
            onClick={() => (onBack ? onBack() : router.push("/users"))}
            aria-label="Back"
            className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 hover:bg-neutral-100"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
        </header>
        <div className="py-12 text-center">
          <p className="text-sm font-medium text-neutral-700">
            Sign in to view negotiations and messages.
          </p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-4 rounded-xl bg-neutral-900 px-5 py-2.5 text-xs font-semibold text-white"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  // Active WhatsApp / OLX Conversation Thread View (no bottom navbar)
  if (selectedThread) {
    const isSeller = detail?.item.seller_id === session.user.id;
    const counterpartyName = detail
      ? isSeller
        ? detail.buyer_username
        : detail.seller_username
      : "Chat";

    return (
      <div className="flex min-h-dvh flex-col bg-[#F7F7F8] pb-24">
        {/* Conversation Header */}
        <header className="sticky top-0 z-30 border-b border-neutral-200/80 bg-white/95 px-3 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSelectedThread(null);
                setDetail(null);
              }}
              aria-label="Back to chats"
              className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-900 hover:bg-neutral-100"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>

            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2B285A] text-xs font-bold text-white">
              {counterpartyName.slice(0, 2).toUpperCase()}
            </div>

            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-bold text-neutral-900">
                {counterpartyName}
              </div>
              <div className="truncate text-[11px] text-neutral-500">
                {isSeller ? "Buyer inquiring" : "Seller"}
              </div>
            </div>

            {detail && (
              <button
                type="button"
                onClick={() => router.push(`/auction/${detail.item.id}`)}
                className="shrink-0 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[11px] font-semibold text-neutral-800"
              >
                View Item
              </button>
            )}
          </div>

          {/* Compact Product Summary Bar */}
          {detail && (
            <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-neutral-200/70 bg-neutral-50 px-2.5 py-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={detail.item.image_url}
                alt={detail.item.title}
                className="h-9 w-9 shrink-0 rounded-lg object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-semibold text-neutral-900">
                  {detail.item.title}
                </div>
                <div className="text-[11px] font-semibold text-neutral-700">
                  {formatInr(detail.item.base_price)} ·{" "}
                  <span className="font-normal text-neutral-500">
                    {detail.item.status === "direct_sale"
                      ? "Negotiable"
                      : detail.item.status.replace("_", " ")}
                  </span>
                </div>
              </div>
            </div>
          )}
        </header>

        {/* Message Stream */}
        <div className="flex-1 space-y-2.5 px-3.5 py-3">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          {loadingDetail && !detail ? (
            <div className="py-10 text-center text-xs text-neutral-400">
              Loading conversation...
            </div>
          ) : detail && detail.messages.length === 0 ? (
            <div className="py-10 text-center text-xs text-neutral-400">
              Say hi or make an offer below to start negotiating.
            </div>
          ) : (
            detail?.messages.map((msg: ChatMessageRecord) => {
              const isMine = msg.sender_id === session.user.id;
              const resolvedOffer =
                msg.offer_amount !== null
                  ? itemOffers.find((o) => o.id === msg.offer_id) ??
                    itemOffers.find(
                      (o) =>
                        o.buyer_id === selectedThread.buyerId &&
                        o.amount === msg.offer_amount &&
                        o.status === "pending"
                    )
                  : undefined;
              const effectiveOfferId = msg.offer_id ?? resolvedOffer?.id ?? null;
              const effectiveOfferStatus =
                resolvedOffer?.status ?? msg.offer_status;

              // Offer Card renders on a crisp standalone white card (no green glass wrapper)
              if (msg.offer_amount !== null) {
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                  >
                    <div className="w-full max-w-[270px] rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.05)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-neutral-400">
                          Offer
                        </span>
                        {effectiveOfferStatus && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                              effectiveOfferStatus === "accepted"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : effectiveOfferStatus === "rejected"
                                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                                  : "bg-amber-50 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {effectiveOfferStatus}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 text-[19px] font-extrabold tracking-tight text-neutral-900">
                        {formatInr(msg.offer_amount)}
                      </div>
                      <p className="mt-0.5 text-[12px] text-neutral-600">
                        {msg.body}
                      </p>

                      {isSeller &&
                        effectiveOfferStatus === "pending" &&
                        effectiveOfferId && (
                          <div className="mt-3 flex gap-2">
                            <button
                              type="button"
                              disabled={actingOfferId === effectiveOfferId}
                              onClick={() =>
                                void handleRespond(effectiveOfferId, "accepted")
                              }
                              className="flex-1 rounded-xl bg-neutral-900 py-2 text-[11.5px] font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50"
                            >
                              {actingOfferId === effectiveOfferId
                                ? "Updating..."
                                : "Accept"}
                            </button>
                            <button
                              type="button"
                              disabled={actingOfferId === effectiveOfferId}
                              onClick={() =>
                                void handleRespond(effectiveOfferId, "rejected")
                              }
                              className="flex-1 rounded-xl border border-neutral-200 bg-white py-2 text-[11.5px] font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        )}

                      <div className="mt-2 text-right text-[10px] text-neutral-400">
                        {formatShortTime(msg.created_at)}
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ${
                      isMine
                        ? "rounded-br-sm bg-neutral-900 text-white"
                        : "rounded-bl-sm border border-neutral-200/80 bg-white text-neutral-900"
                    }`}
                  >
                    <p className="text-[13px] leading-snug">{msg.body}</p>
                    <div
                      className={`mt-1 text-right text-[10px] ${
                        isMine ? "text-neutral-300" : "text-neutral-400"
                      }`}
                    >
                      {formatShortTime(msg.created_at)}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Bottom Composer Anchored at Viewport Bottom (no bottom navbar) */}
        <div className="pointer-events-none fixed bottom-[max(14px,env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-[440px] -translate-x-1/2 px-3">
          <form
            onSubmit={handleSend}
            className="pointer-events-auto rounded-2xl border border-neutral-200/90 bg-white/95 p-2 shadow-[0_8px_28px_rgba(15,23,42,0.10)] backdrop-blur-xl space-y-2"
          >
            {showOfferInput && (
              <div className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5">
                <span className="text-xs font-bold text-neutral-800">₹</span>
                <input
                  type="number"
                  min={1}
                  placeholder="Enter offer amount..."
                  value={offerInput}
                  onChange={(e) => setOfferInput(e.target.value)}
                  className="flex-1 bg-transparent text-xs font-semibold text-neutral-900 outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowOfferInput(false);
                    setOfferInput("");
                  }}
                  className="text-xs font-semibold text-neutral-500"
                >
                  ×
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              {!isSeller && detail?.item.status === "direct_sale" && (
                <button
                  type="button"
                  onClick={() => setShowOfferInput((prev) => !prev)}
                  className={`shrink-0 rounded-xl px-2.5 py-2 text-[11px] font-bold transition ${
                    showOfferInput
                      ? "bg-neutral-900 text-white"
                      : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200/80"
                  }`}
                >
                  ₹ Offer
                </button>
              )}

              <input
                type="text"
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Message..."
                className="min-w-0 flex-1 bg-transparent px-2 text-[13px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
              />

              <button
                type="submit"
                disabled={
                  sending ||
                  (!messageText.trim() &&
                    (!showOfferInput || !offerInput.trim()))
                }
                aria-label="Send message"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FF827D] text-white transition hover:brightness-95 disabled:opacity-40"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 2 11 13" />
                  <path d="m22 2-7 20-4-9-9-4Z" />
                </svg>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // OLX / WhatsApp Threads List (Inbox) with Back button (no bottom navbar)
  return (
    <div className="min-h-dvh bg-white pb-10">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-neutral-100 bg-white/95 px-4 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (onBack ? onBack() : router.push("/users"))}
            aria-label="Back to Home"
            className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 hover:bg-neutral-100"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <h1 className="text-[17px] font-bold tracking-tight text-neutral-900">
            Chats
          </h1>
        </div>
        <span className="text-xs text-neutral-400">
          {threads.length} {threads.length === 1 ? "chat" : "chats"}
        </span>
      </header>

      <div className="px-4 pt-3">
        {loadingThreads ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-2xl border border-neutral-100 p-3"
              >
                <div className="h-12 w-12 rounded-xl bg-neutral-100" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-32 rounded bg-neutral-100" />
                  <div className="h-3 w-44 rounded bg-neutral-100" />
                </div>
              </div>
            ))}
          </div>
        ) : threads.length === 0 ? (
          <div className="mt-10 rounded-3xl border border-neutral-100 bg-neutral-50/70 p-6 text-center">
            <p className="text-sm font-semibold text-neutral-800">
              No conversations yet
            </p>
            <p className="mt-1 text-xs leading-relaxed text-neutral-500">
              When you negotiate on a listing or a buyer messages you about your
              product, the chat appears here.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {threads.map((t) => (
              <button
                key={t.thread_key}
                type="button"
                onClick={() => handleOpenThread(t.item_id, t.buyer_id)}
                className="flex w-full items-center gap-3 rounded-2xl border border-neutral-200/75 bg-white p-2.5 text-left shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition hover:border-neutral-300 active:scale-[0.99]"
              >
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-neutral-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={t.item_image_url}
                    alt={t.item_title}
                    className="h-full w-full object-cover"
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13.5px] font-bold text-neutral-900">
                      {t.counterparty_username}
                    </span>
                    <span className="shrink-0 text-[10.5px] text-neutral-400">
                      {formatShortTime(t.updated_at)}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] font-medium text-neutral-700">
                    <span className="truncate">{t.item_title}</span>
                    <span className="shrink-0 text-neutral-400">·</span>
                    <span className="shrink-0 font-semibold text-neutral-900">
                      {formatInr(t.item_base_price)}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center gap-1.5">
                    {t.last_offer_status && (
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold capitalize ${
                          t.last_offer_status === "accepted"
                            ? "bg-emerald-50 text-emerald-700"
                            : t.last_offer_status === "rejected"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        {t.last_offer_status}
                      </span>
                    )}
                    <span className="truncate text-[11.5px] text-neutral-500">
                      {t.last_message}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
