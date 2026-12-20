"use client";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import { LOGO_HEIGHT, LOGO_PIECES, LOGO_WIDTH } from "@/lib/logoAnimationSpec";
import {
  type AnnouncementRecord,
  fetchActiveAuctions,
  fetchDirectSaleItems,
  fetchMe,
  fetchNotifications,
  fetchOpenAnnouncements,
  getNotificationStreamUrl,
  markAllNotificationsRead,
  markNotificationRead,
  updateProfileName,
  type AppNotificationRecord,
  type SellItem,
} from "@/lib/api";
import { readHomeFeedCache, writeHomeFeedCache } from "@/lib/feedCache";
import {
  clearSession,
  getSession,
  getUserInitials,
  saveSession,
  type AuthUser,
} from "@/lib/auth";
import { formatInr, formatTimeRemaining } from "@/lib/formatters";
import {
  ANGADI_CATEGORIES,
  CategoryIcon,
  type CategoryId,
} from "@/components/CategoryIcons";
import { AngadiAiView } from "@/components/AngadiAiView";
import { AngadiChatsView } from "@/components/AngadiChatsView";
import { CachedImg } from "@/components/CachedImg";

type BottomTab = "home" | "ai" | "chats" | "profile";

const SEARCH_TOPICS = ANGADI_CATEGORIES.map((c) => c.searchTerm);

const DRAWER_MENU_ITEMS = [
  { label: "About ANGADI", href: null },
  { label: "Business Announcements", href: "/announcements" },
  { label: "My Listings", href: "/my-auctions?tab=sale" },
  { label: "My Auctions", href: "/my-auctions?tab=auctions" },
  { label: "Reset Password", href: null },
  { label: "Help desk", href: null },
] as const;

function getNotifMeta(notifType: string): {
  label: string;
  pillClass: string;
  dotClass: string;
} {
  switch (notifType) {
    case "view":
      return {
        label: "Viewed",
        pillClass: "bg-sky-50 text-sky-700",
        dotClass: "bg-sky-500",
      };
    case "offer":
      return {
        label: "Negotiation",
        pillClass: "bg-violet-50 text-violet-700",
        dotClass: "bg-[#8B6EFF]",
      };
    case "offer_accepted":
      return {
        label: "Accepted",
        pillClass: "bg-emerald-50 text-emerald-700",
        dotClass: "bg-emerald-500",
      };
    case "offer_rejected":
      return {
        label: "Declined",
        pillClass: "bg-[#FF827D]/15 text-red-700",
        dotClass: "bg-[#FF827D]",
      };
    case "bid":
      return {
        label: "Auction Bid",
        pillClass: "bg-amber-50 text-amber-800",
        dotClass: "bg-amber-500",
      };
    case "message":
      return {
        label: "Message",
        pillClass: "bg-teal-50 text-teal-800",
        dotClass: "bg-teal-500",
      };
    default:
      return {
        label: "Update",
        pillClass: "bg-neutral-100 text-neutral-600",
        dotClass: "bg-neutral-400",
      };
  }
}

export function AngadiHomeSkeleton() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [allAuctions, setAllAuctions] = useState<SellItem[]>([]);
  const [allDirectItems, setAllDirectItems] = useState<SellItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [searchResults, setSearchResults] = useState<{
    auctions: SellItem[];
    directItems: SellItem[];
    announcements: AnnouncementRecord[];
  } | null>(null);
  const [showAllAuctions, setShowAllAuctions] = useState(false);
  const [activeTab, setActiveTab] = useState<BottomTab>("home");
  const [profileOpen, setProfileOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [createToast, setCreateToast] = useState<"Auction" | "Sale" | null>(
    null
  );
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | null>(
    null
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [topicIndex, setTopicIndex] = useState(0);
  const [isScrolled, setIsScrolled] = useState(false);

  const [authToken, setAuthToken] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotificationRecord[]>(
    []
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveToast, setLiveToast] = useState<AppNotificationRecord | null>(
    null
  );
  const [chatTarget, setChatTarget] = useState<{
    itemId: string;
    buyerId: string;
  } | null>(null);
  const [chatTick, setChatTick] = useState(0);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);

  useEffect(() => {
    const active = getSession();
    setCurrentUser(active?.user ?? null);
    setAuthToken(active?.token ?? null);
    if (active?.token) {
      fetchMe(active.token)
        .then((fresh) => {
          setCurrentUser(fresh);
          saveSession(active.token, fresh);
        })
        .catch(() => {
          // keep cached session if offline
        });
    }
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get("tab");
      if (tab === "ai") setActiveTab("ai");
      if (tab === "chats") {
        setActiveTab("chats");
        const item = params.get("item");
        const buyer = params.get("buyer");
        if (item && buyer) {
          setChatTarget({ itemId: item, buyerId: buyer });
        }
      }
      if (tab) {
        window.history.replaceState(null, "", "/users");
      }
    }
  }, []);

  // Real-time notifications (SSE stream + periodic sync fallback)
  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    let toastTimer: number | null = null;
    let lastTopId: string | null = null;

    const syncNotifications = async () => {
      try {
        const res = await fetchNotifications(authToken);
        if (cancelled) return;
        setNotifications(res.notifications);
        setUnreadCount(res.unread_count);
        const latest = res.notifications[0];
        if (latest && !latest.is_read && lastTopId && latest.id !== lastTopId) {
          setLiveToast(latest);
          if (toastTimer) window.clearTimeout(toastTimer);
          toastTimer = window.setTimeout(() => setLiveToast(null), 4500);
        }
        if (latest) lastTopId = latest.id;
      } catch {
        // ignore offline polling errors
      }
    };

    void syncNotifications();
    const poll = window.setInterval(() => void syncNotifications(), 4000);

    let es: EventSource | null = null;
    try {
      es = new EventSource(getNotificationStreamUrl(authToken));
      es.addEventListener("notification", (ev) => {
        try {
          const incoming = JSON.parse(
            (ev as MessageEvent<string>).data
          ) as AppNotificationRecord;
          lastTopId = incoming.id;
          setNotifications((prev) => [
            incoming,
            ...prev.filter((n) => n.id !== incoming.id),
          ]);
          setUnreadCount((c) => c + 1);
          setLiveToast(incoming);
          if (toastTimer) window.clearTimeout(toastTimer);
          toastTimer = window.setTimeout(() => setLiveToast(null), 4500);
        } catch {
          // ignore parse errors
        }
      });
      es.addEventListener("chat", () => {
        setChatTick((t) => t + 1);
      });
    } catch {
      // ignore EventSource errors
    }

    return () => {
      cancelled = true;
      window.clearInterval(poll);
      if (toastTimer) window.clearTimeout(toastTimer);
      es?.close();
    };
  }, [authToken]);

  useLayoutEffect(() => {
    const cached = readHomeFeedCache();
    if (cached) {
      setAllAuctions(cached.auctions);
      setAllDirectItems(cached.directItems);
      setAnnouncements(cached.announcements);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const trimmed = searchQuery.trim();

    if (!trimmed) {
      setSearchResults(null);
      Promise.all([
        fetchActiveAuctions().catch(() => null),
        fetchDirectSaleItems().catch(() => null),
        fetchOpenAnnouncements().catch(() => null),
      ]).then(([liveAuctions, directItems, openAnnouncements]) => {
        if (cancelled) return;
        const cached = readHomeFeedCache();
        const nextAuctions = liveAuctions ?? cached?.auctions ?? [];
        const nextDirect = directItems ?? cached?.directItems ?? [];
        const nextAnnouncements = openAnnouncements ?? cached?.announcements ?? [];
        setAllAuctions(nextAuctions);
        setAllDirectItems(nextDirect);
        setAnnouncements(nextAnnouncements);
        if (liveAuctions && directItems && openAnnouncements) {
          writeHomeFeedCache(liveAuctions, directItems, openAnnouncements);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setTimeout(() => {
      Promise.all([
        fetchActiveAuctions(undefined, trimmed).catch(() => [] as SellItem[]),
        fetchDirectSaleItems(undefined, trimmed).catch(() => [] as SellItem[]),
        fetchOpenAnnouncements(undefined, trimmed).catch(
          () => [] as AnnouncementRecord[]
        ),
      ]).then(([liveAuctions, directItems, openAnnouncements]) => {
        if (cancelled) return;
        setSearchResults({
          auctions: liveAuctions,
          directItems,
          announcements: openAnnouncements,
        });
      });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const { auctions, popularItems, visibleAnnouncements } = useMemo(() => {
    const matchesSelectedCategory = (itemCat: string) => {
      if (!selectedCategory || selectedCategory === "general") return true;
      const norm = itemCat.toLowerCase();
      if (selectedCategory === "metal-scrap") return norm.includes("metal");
      if (selectedCategory === "papers-books") return norm.includes("paper");
      return (
        norm === selectedCategory.toLowerCase() ||
        norm ===
          (ANGADI_CATEGORIES.find((c) => c.id === selectedCategory)?.label.toLowerCase() ??
            "")
      );
    };

    const sourceAuctions = searchResults ? searchResults.auctions : allAuctions;
    const sourceDirect = searchResults ? searchResults.directItems : allDirectItems;
    const sourceAnnouncements = searchResults
      ? searchResults.announcements
      : announcements;

    return {
      auctions: sourceAuctions.filter((item) =>
        matchesSelectedCategory(item.category)
      ),
      // Auctions belong strictly in the Auction section; Popular only shows direct-sale items.
      popularItems: sourceDirect.filter((item) =>
        matchesSelectedCategory(item.category)
      ),
      visibleAnnouncements: sourceAnnouncements,
    };
  }, [allAuctions, allDirectItems, announcements, searchResults, selectedCategory]);

  useEffect(() => {
    if (!profileOpen && !createMenuOpen && !notifOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setProfileOpen(false);
        setCreateMenuOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [profileOpen, createMenuOpen, notifOpen]);

  useEffect(() => {
    if (!createToast) return;
    const timer = window.setTimeout(() => setCreateToast(null), 2000);
    return () => window.clearTimeout(timer);
  }, [createToast]);

  useEffect(() => {
    if (prefersReducedMotion || searchQuery.length > 0 || searchFocused) return;
    const id = window.setInterval(() => {
      setTopicIndex((prev) => (prev + 1) % SEARCH_TOPICS.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, [prefersReducedMotion, searchQuery, searchFocused]);

  const { scrollY } = useScroll();

  useMotionValueEvent(scrollY, "change", (latest) => {
    const next = latest > 8;
    if (next !== isScrolled) {
      setIsScrolled(next);
    }
  });

  // Smoothly tuck the hero headline + blurred backdrop into the sticky navbar on scroll
  const heroOpacity = useTransform(scrollY, [0, 96], [1, 0]);
  const heroY = useTransform(scrollY, [0, 96], [0, -18]);
  const heroScale = useTransform(scrollY, [0, 96], [1, 0.94]);

  return (
    <div className="relative mx-auto min-h-dvh w-full max-w-[440px] overflow-x-clip bg-[#2B285A] sm:border-x sm:border-neutral-200/40">
      {/* Right-side Profile Menu revealed underneath as the home screen scales & slides left */}
      <aside
        aria-label="Profile menu"
        aria-hidden={!profileOpen}
        className={`fixed inset-y-0 left-1/2 z-10 flex w-full max-w-[440px] -translate-x-1/2 justify-end bg-[#2B285A] px-6 pt-20 pb-[max(28px,env(safe-area-inset-bottom))] text-white transition-opacity duration-200 ${
          profileOpen
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0"
        }`}
      >
        <div className="flex w-[64%] flex-col">
          <h2 className="text-[20px] font-bold tracking-tight text-white">
            Menu
          </h2>

          {/* Avatar box + Signed-in User Name, Mobile & Role */}
          <div className="mt-5">
            <div className="flex h-[84px] w-[84px] items-center justify-center rounded-2xl border border-white/25 bg-white/10 text-2xl font-bold uppercase text-white">
              {getUserInitials(currentUser) ? (
                getUserInitials(currentUser)
              ) : (
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-white/80"
                  aria-hidden="true"
                >
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              )}
            </div>
            {currentUser ? (
              <div className="mt-4">
                {editingName ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const trimmed = nameDraft.trim();
                      if (trimmed.length < 2 || !authToken || savingName) return;
                      setSavingName(true);
                      try {
                        const updated = await updateProfileName(authToken, trimmed);
                        setCurrentUser(updated);
                        saveSession(authToken, updated);
                        setEditingName(false);
                      } catch {
                        // ignore transient error
                      } finally {
                        setSavingName(false);
                      }
                    }}
                    className="space-y-2"
                  >
                    <input
                      type="text"
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      placeholder="Enter your name"
                      autoFocus
                      className="h-9 w-full rounded-lg border border-white/25 bg-white/10 px-2.5 text-sm font-medium text-white outline-none placeholder:text-white/45 focus:border-white/60"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={savingName || nameDraft.trim().length < 2}
                        className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-[#2B285A] disabled:opacity-50"
                      >
                        {savingName ? "Saving..." : "Save"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingName(false)}
                        className="rounded-lg px-2 py-1 text-xs font-medium text-white/70 hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center gap-2">
                    {currentUser.full_name?.trim() ? (
                      <>
                        <p className="truncate text-[16px] font-bold text-white">
                          {currentUser.full_name}
                        </p>
                        <button
                          type="button"
                          aria-label="Edit name"
                          onClick={() => {
                            setNameDraft(currentUser.full_name ?? "");
                            setEditingName(true);
                          }}
                          className="shrink-0 rounded-md p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                          </svg>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft("");
                          setEditingName(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
                      >
                        + Add your name
                      </button>
                    )}
                  </div>
                )}
                <p className="mt-1 truncate text-[13.5px] font-medium text-white/80">
                  {currentUser.username}
                </p>
                <p className="mt-0.5 text-[11px] uppercase tracking-wider text-white/50">
                  {currentUser.role} account
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                <div className="h-3.5 w-36 rounded-full bg-white/85" />
                <div className="h-3.5 w-24 rounded-full bg-white/85" />
                <div className="h-2.5 w-28 rounded-full bg-white/35" />
              </div>
            )}
          </div>

          {/* Menu list matching the clean spacing & typography of the reference */}
          <nav aria-label="Profile navigation" className="mt-8 space-y-5">
            {DRAWER_MENU_ITEMS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  if (item.href) {
                    setProfileOpen(false);
                    router.push(item.href);
                  }
                }}
                className="block w-full text-left text-[15px] font-medium text-white/95 transition hover:text-white"
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Divider + Logout */}
          <div className="mt-6 border-t border-white/15 pt-5">
            <button
              type="button"
              onClick={() => {
                clearSession();
                router.push("/");
              }}
              className="block w-full text-left text-[15px] font-medium text-white/65 transition hover:text-white"
            >
              Logout
            </button>
          </div>
        </div>
      </aside>

      {/* Main White Home Screen: scales down, rounds corners, and slides left when Profile opens */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{
          opacity: 1,
          x: profileOpen ? "-64%" : 0,
          scale: profileOpen ? 0.78 : 1,
          borderRadius: profileOpen ? 32 : 0,
        }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
        }
        style={{ transformOrigin: "50% 50%" }}
        onClick={profileOpen ? () => setProfileOpen(false) : undefined}
        className={`relative z-20 w-full bg-white text-neutral-900 ${
          profileOpen
            ? "h-dvh cursor-pointer overflow-hidden shadow-[0_24px_60px_rgba(10,8,30,0.45)] will-change-transform"
            : activeTab === "ai" || activeTab === "chats"
              ? "min-h-dvh overflow-x-clip"
              : "min-h-dvh overflow-x-clip pb-28"
        }`}
      >
        {activeTab === "ai" && (
          <AngadiAiView
            onBack={() => {
              if (typeof window !== "undefined" && window.location.search) {
                window.history.replaceState(null, "", "/users");
              }
              setActiveTab("home");
            }}
          />
        )}
        {activeTab === "chats" && (
          <AngadiChatsView
            initialItemId={chatTarget?.itemId ?? null}
            initialBuyerId={chatTarget?.buyerId ?? null}
            realtimeTick={chatTick}
            onBack={() => {
              if (typeof window !== "undefined" && window.location.search) {
                window.history.replaceState(null, "", "/users");
              }
              setChatTarget(null);
              setActiveTab("home");
            }}
          />
        )}
        <div
          className={
            activeTab === "ai" || activeTab === "chats" ? "hidden" : ""
          }
        >
        {/* Sticky frosted navbar pinned across the entire page scroll */}
        <header
          className={`sticky top-0 z-30 flex h-14 items-center justify-between px-4 transition-all duration-200 ${
            isScrolled
              ? "border-b border-neutral-200/70 bg-white/75 shadow-[0_4px_20px_rgba(15,23,42,0.05)] backdrop-blur-xl"
              : "border-b border-transparent bg-transparent"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <svg
              width={26}
              height={Math.round((26 * LOGO_HEIGHT) / LOGO_WIDTH)}
              viewBox={`0 0 ${LOGO_WIDTH} ${LOGO_HEIGHT}`}
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d={LOGO_PIECES.coral.pathD}
                fill={LOGO_PIECES.coral.color}
              />
              <path
                d={LOGO_PIECES.lavender.pathD}
                fill={LOGO_PIECES.lavender.color}
              />
              <path d={LOGO_PIECES.mint.pathD} fill={LOGO_PIECES.mint.color} />
            </svg>
            <span className="text-base font-extrabold tracking-[0.14em] text-neutral-900">
              ANGADI
            </span>
          </div>

          {/* Notification bell + live unread badge */}
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => {
              setProfileOpen(false);
              setCreateMenuOpen(false);
              setNotifOpen(true);
            }}
            className="relative flex h-9 w-9 items-center justify-center rounded-full text-neutral-800 transition hover:bg-neutral-100/80 active:scale-95"
          >
            <svg
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2.5v1" />
              <path d="M6.5 9.2a5.5 5.5 0 0 1 11 0c0 5.3 2.1 7.2 2.5 7.8H4c.4-.6 2.5-2.5 2.5-7.8Z" />
              <path d="M10.2 19.5a2 2 0 0 0 3.6 0" />
            </svg>
            {unreadCount > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF827D] px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>
        </header>

        {/* Upper hero zone: ends at the search bar's centerline so the search bar sits 50% on it and 50% outside */}
        <div className="relative z-0 -mt-14 overflow-hidden border-b border-neutral-200/70 bg-neutral-50/40 pt-14 pb-[42px]">
          {/* Rotating, heavily blurred ANGADI logo clipped cleanly at the hero bottom edge */}
          <motion.div
            aria-hidden="true"
            style={
              prefersReducedMotion
                ? undefined
                : { opacity: heroOpacity, y: heroY }
            }
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          >
            <div className="absolute left-1/2 top-4 -translate-x-1/2">
              <motion.div
                style={{ transformOrigin: "50% 50%" }}
                animate={prefersReducedMotion ? { rotate: 0 } : { rotate: 360 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 18, repeat: Infinity, ease: "linear" }
                }
                className="opacity-55 blur-[28px] will-change-transform"
              >
                <svg
                  width={250}
                  height={Math.round((250 * LOGO_HEIGHT) / LOGO_WIDTH)}
                  viewBox={`0 0 ${LOGO_WIDTH} ${LOGO_HEIGHT}`}
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d={LOGO_PIECES.coral.pathD}
                    fill={LOGO_PIECES.coral.color}
                  />
                  <path
                    d={LOGO_PIECES.lavender.pathD}
                    fill={LOGO_PIECES.lavender.color}
                  />
                  <path
                    d={LOGO_PIECES.mint.pathD}
                    fill={LOGO_PIECES.mint.color}
                  />
                </svg>
              </motion.div>
            </div>
          </motion.div>

          {/* Hero title tucks gently into the navbar as you scroll */}
          <motion.section
            style={
              prefersReducedMotion
                ? undefined
                : { opacity: heroOpacity, y: heroY, scale: heroScale }
            }
            className="relative z-10 px-4 pt-4 text-center will-change-transform"
          >
            <h1 className="text-[22px] font-medium leading-[1.25] tracking-tight text-neutral-900">
              Your next find
              <br />
              is just a search away
            </h1>
          </motion.section>
        </div>

        {/* Lower pure-white surface: search bar overlaps -26px (50% on hero card, 50% on white below) */}
        <div className="relative z-10 bg-white">
          {/* Search pill bar */}
          <section className="relative z-20 -mt-[26px] px-4">
            <div className="relative flex h-[52px] items-center gap-3 rounded-full border border-white/95 bg-white/75 px-4 shadow-[0_10px_28px_-8px_rgba(15,23,42,0.10),0_2px_8px_-2px_rgba(15,23,42,0.04),inset_0_1px_0_rgba(255,255,255,0.95)] ring-1 ring-neutral-900/[0.04] backdrop-blur-md transition focus-within:bg-white/95 focus-within:ring-neutral-900/10">
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0 text-neutral-900"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7.5" />
                <path d="m20.5 20.5-4.2-4.2" />
              </svg>

              <div className="relative flex h-full flex-1 items-center">
                {searchQuery.length === 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center gap-1.5 text-[15px] tracking-[-0.01em]"
                  >
                    <span className="font-normal text-neutral-900">Search</span>
                    <div className="relative h-5 overflow-hidden">
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span
                          key={SEARCH_TOPICS[topicIndex]}
                          initial={
                            prefersReducedMotion
                              ? { opacity: 1, y: 0 }
                              : { opacity: 0, y: 6 }
                          }
                          animate={{ opacity: 1, y: 0 }}
                          exit={
                            prefersReducedMotion
                              ? { opacity: 1, y: 0 }
                              : { opacity: 0, y: -6 }
                          }
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : { duration: 0.22, ease: "easeOut" }
                          }
                          className="block whitespace-nowrap font-normal text-neutral-400"
                        >
                          for {SEARCH_TOPICS[topicIndex]}
                        </motion.span>
                      </AnimatePresence>
                    </div>
                  </div>
                )}

                <input
                  type="search"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search"
                  className="relative z-10 h-full w-full bg-transparent text-[15px] tracking-[-0.01em] text-neutral-900 outline-none"
                />
              </div>

              <button
                type="button"
                aria-label="Filter results"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-900/5 active:scale-95"
              >
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="5" y1="4" x2="5" y2="20" />
                  <line x1="2.5" y1="14.5" x2="7.5" y2="14.5" />
                  <line x1="12" y1="4" x2="12" y2="20" />
                  <line x1="9.5" y1="9.5" x2="14.5" y2="9.5" />
                  <line x1="19" y1="4" x2="19" y2="20" />
                  <line x1="16.5" y1="15.5" x2="21.5" y2="15.5" />
                </svg>
              </button>
            </div>
          </section>

          {/* 3x2 Category Boxes */}
          <section aria-label="Categories" className="px-4 pt-3.5">
            <div className="grid grid-cols-3 gap-2.5">
              {ANGADI_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setSelectedCategory((prev) =>
                        prev === cat.id ? null : cat.id
                      )
                    }
                    className={`flex flex-col items-center justify-center gap-2 rounded-2xl border px-1.5 py-3.5 transition active:scale-[0.98] ${
                      active
                        ? "border-neutral-900 bg-white"
                        : "border-neutral-200/75 bg-neutral-50/85 hover:border-neutral-300/80"
                    }`}
                  >
                    <CategoryIcon id={cat.id} />
                    <span className="whitespace-nowrap text-[11.5px] font-medium leading-tight tracking-[-0.01em] text-neutral-900">
                      {cat.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Auction carousel (rendered only when live auctions exist) */}
          {auctions.length > 0 && (
            <section className="pt-6">
              <div className="flex items-center justify-between px-4">
                <h2 className="text-[15px] font-semibold tracking-tight text-neutral-900">
                  Auction
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAllAuctions((prev) => !prev)}
                  className="text-xs font-medium text-[#FF827D] transition hover:opacity-80"
                >
                  {showAllAuctions ? "Show Row" : "View All"}
                </button>
              </div>

              <div
                className={
                  showAllAuctions
                    ? "mt-3 grid grid-cols-2 gap-3 px-4"
                    : "no-scrollbar mt-3 flex gap-3 overflow-x-auto px-4 pb-1"
                }
              >
                {auctions.map((item) => (
                  <article
                    key={item.id}
                    onClick={() => router.push(`/auction/${item.id}`)}
                    className={
                      showAllAuctions
                        ? "cursor-pointer"
                        : "w-[228px] shrink-0 cursor-pointer"
                    }
                  >
                    <div className="relative h-[122px] w-full overflow-hidden rounded-2xl border border-neutral-100 bg-neutral-100">
                      <CachedImg
                        src={item.image_url}
                        alt={item.title}
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute left-2.5 top-2.5 rounded-md bg-white/95 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-800">
                        {item.category}
                      </span>
                      <span className="absolute right-2.5 top-2.5 rounded-md bg-neutral-900/85 px-2 py-0.5 text-[10px] font-medium text-white">
                        {formatTimeRemaining(item.auction_ends_at)}
                      </span>
                    </div>
                    <div className="mt-2 px-0.5">
                      <h3 className="truncate text-[13.5px] font-semibold text-neutral-900">
                        {item.title}
                      </h3>
                      <div className="mt-0.5 flex items-center justify-between text-xs">
                        <span className="font-bold text-neutral-900">
                          {formatInr(
                            item.current_highest_bid ?? item.base_price
                          )}
                        </span>
                        <span className="text-neutral-400">
                          {item.bid_count}{" "}
                          {item.bid_count === 1 ? "bid" : "bids"}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Popular direct-sale list (rendered only when live listings exist) */}
          {popularItems.length > 0 && (
            <section className="px-4 pt-6">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-neutral-900">
                  Popular
                </h2>
              </div>

              <div className="mt-3 space-y-3">
                {popularItems.map((item) => (
                  <article
                    key={item.id}
                    onClick={() => router.push(`/auction/${item.id}`)}
                    className="flex cursor-pointer gap-3 rounded-2xl border border-neutral-100 bg-white p-2.5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition hover:border-neutral-200"
                  >
                    <CachedImg
                      src={item.image_url}
                      alt={item.title}
                      className="h-[88px] w-[88px] shrink-0 rounded-xl border border-neutral-100 bg-neutral-100 object-cover"
                    />
                    <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-sm font-semibold text-neutral-900">
                            {item.title}
                          </h3>
                          <span className="shrink-0 text-[11px] font-medium text-neutral-400">
                            {item.status === "auction"
                              ? formatTimeRemaining(item.auction_ends_at)
                              : "Buy Now"}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-neutral-500">
                          {item.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-neutral-400">
                          {item.category} · Negotiable
                        </span>
                        <span className="font-bold text-neutral-900">
                          {formatInr(item.base_price)}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Business Announcements section (rendered cleanly with px-4 alignment) */}
          {visibleAnnouncements.length > 0 && (
            <section className="px-4 pt-6">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold tracking-tight text-neutral-900">
                  Business Announcements
                </h2>
                <button
                  type="button"
                  onClick={() => router.push("/announcements")}
                  className="text-xs font-medium text-[#FF827D] transition hover:opacity-80"
                >
                  View All
                </button>
              </div>

              <div className="mt-3 space-y-2.5">
                {visibleAnnouncements.slice(0, 3).map((ann) => (
                  <article
                    key={ann.id}
                    onClick={() => router.push("/announcements")}
                    className="cursor-pointer rounded-2xl border border-neutral-100 bg-white p-3.5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition hover:border-neutral-300"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                          {ann.category}
                        </span>
                        <h3 className="mt-1 text-sm font-semibold text-neutral-900">
                          {ann.title}
                        </h3>
                        <p className="text-[11px] text-neutral-500">
                          {ann.business_name} · {ann.locality}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-semibold text-neutral-800">
                        {ann.required_quantity} {ann.unit}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
        </div>
      </motion.div>

      {/* Floating Bottom Navigation Bar: pinned to viewport bottom, moves & scales with the white screen */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{
          opacity: 1,
          x: profileOpen ? "-64%" : 0,
          scale: profileOpen ? 0.78 : 1,
        }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
        }
        style={{ transformOrigin: "50% 50%" }}
        className="pointer-events-none fixed inset-0 z-30 mx-auto w-full max-w-[440px]"
      >
        {/* Dismissible backdrop when '+' Create menu is open */}
        <AnimatePresence>
          {createMenuOpen && !profileOpen && (
            <motion.div
              aria-hidden="true"
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
              transition={
                prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }
              }
              onClick={() => setCreateMenuOpen(false)}
              className="pointer-events-auto absolute inset-0 bg-neutral-900/15 backdrop-blur-[1px]"
            />
          )}
        </AnimatePresence>

        {/* Subtle feedback pill after picking Auction or Sale */}
        <AnimatePresence>
          {createToast && !profileOpen && (
            <motion.div
              role="status"
              initial={
                prefersReducedMotion
                  ? { opacity: 1, y: 0 }
                  : { opacity: 0, y: 8 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 1, y: 0 }
                  : { opacity: 0, y: 6 }
              }
              transition={{ duration: 0.2 }}
              className="pointer-events-none absolute bottom-[88px] left-1/2 -translate-x-1/2 rounded-full bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm"
            >
              Create {createToast} listing
            </motion.div>
          )}
        </AnimatePresence>

        {/* Auction / Sell / Repair three-option popup above the '+' pill */}
        <AnimatePresence>
          {createMenuOpen && !profileOpen && (
            <motion.div
              role="menu"
              aria-label="Create listing options"
              initial={
                prefersReducedMotion
                  ? { opacity: 1, y: 0, scale: 1 }
                  : { opacity: 0, y: 12, scale: 0.94 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 1, y: 0, scale: 1 }
                  : { opacity: 0, y: 10, scale: 0.94 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 420, damping: 30 }
              }
              className="pointer-events-auto absolute bottom-[max(84px,calc(env(safe-area-inset-bottom)+70px))] left-1/2 grid w-[336px] max-w-[calc(100vw-32px)] -translate-x-1/2 grid-cols-3 gap-2"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  router.push("/auction");
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200/90 bg-white px-2 py-3.5 text-center shadow-[0_8px_24px_rgba(15,23,42,0.10)] transition hover:border-neutral-300 active:scale-[0.97]"
              >
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-neutral-900"
                  aria-hidden="true"
                >
                  <path d="m14.5 12.5-8 8a2.119 2.119 0 1 1-3-3l8-8" />
                  <path d="m16 16 6-6" />
                  <path d="m8 8 6-6" />
                  <path d="m9 7 8 8" />
                  <path d="m21 11-8-8" />
                </svg>
                <span className="text-[12.5px] font-semibold text-neutral-900">
                  Auction
                </span>
                <span className="text-[10.5px] text-neutral-400">
                  Live bidding
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  router.push("/sale");
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200/90 bg-white px-2 py-3.5 text-center shadow-[0_8px_24px_rgba(15,23,42,0.10)] transition hover:border-neutral-300 active:scale-[0.97]"
              >
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-neutral-900"
                  aria-hidden="true"
                >
                  <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
                  <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
                </svg>
                <span className="text-[12.5px] font-semibold text-neutral-900">
                  Sell
                </span>
                <span className="text-[10.5px] text-neutral-400">
                  Fixed price
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  router.push("/repair");
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200/90 bg-white px-2 py-3.5 text-center shadow-[0_8px_24px_rgba(15,23,42,0.10)] transition hover:border-neutral-300 active:scale-[0.97]"
              >
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-neutral-900"
                  aria-hidden="true"
                >
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
                </svg>
                <span className="text-[12.5px] font-semibold text-neutral-900">
                  Repair
                </span>
                <span className="text-[10.5px] text-neutral-400">
                  Fix &amp; reuse
                </span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <nav
          aria-label="Bottom navigation"
          className={`absolute bottom-[max(14px,env(safe-area-inset-bottom))] left-1/2 grid w-[calc(100%-32px)] max-w-[408px] -translate-x-1/2 grid-cols-5 items-center rounded-[26px] border border-neutral-200/80 bg-white/95 px-2.5 py-2 shadow-[0_8px_28px_rgba(15,23,42,0.08)] backdrop-blur-xl ${
            profileOpen || activeTab === "ai" || activeTab === "chats"
              ? "pointer-events-none hidden"
              : "pointer-events-auto"
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setActiveTab("home");
              setProfileOpen(false);
              setCreateMenuOpen(false);
            }}
            className={`flex flex-col items-center justify-center gap-1 py-0.5 text-[10.5px] font-medium transition ${
              activeTab === "home" && !profileOpen
                ? "text-neutral-900"
                : "text-neutral-400"
            }`}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill={activeTab === "home" && !profileOpen ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V9.5Z" />
            </svg>
            Home
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("ai");
              setProfileOpen(false);
              setCreateMenuOpen(false);
            }}
            className={`flex flex-col items-center justify-center gap-1 py-0.5 text-[10.5px] font-medium transition ${
              activeTab === "ai" && !profileOpen
                ? "text-neutral-900"
                : "text-neutral-400"
            }`}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill={activeTab === "ai" && !profileOpen ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3l1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7Z" />
              <path d="M18.5 16v3" />
              <path d="M17 17.5h3" />
            </svg>
            AI Mode
          </button>

          {/* Center Coral '+' Action Pill (clean, no glow; rotates 45deg when menu open) */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              aria-label="Create listing"
              aria-expanded={createMenuOpen}
              onClick={() => setCreateMenuOpen((prev) => !prev)}
              className="flex h-10 w-[52px] items-center justify-center rounded-full bg-[#FF827D] text-white transition hover:brightness-95 active:scale-95"
            >
              <motion.svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                animate={{ rotate: createMenuOpen ? 45 : 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.2, ease: "easeOut" }
                }
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </motion.svg>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTab("chats");
              setChatTarget(null);
              setProfileOpen(false);
              setCreateMenuOpen(false);
            }}
            className={`relative flex flex-col items-center justify-center gap-1 py-0.5 text-[10.5px] font-medium transition ${
              activeTab === "chats" && !profileOpen
                ? "text-neutral-900"
                : "text-neutral-400"
            }`}
          >
            {notifications.some(
              (n) =>
                !n.is_read &&
                (n.notif_type === "offer" || n.notif_type === "message")
            ) && (
              <span className="absolute right-3 top-0.5 h-2 w-2 rounded-full bg-[#FF827D]" />
            )}
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill={
                activeTab === "chats" && !profileOpen ? "currentColor" : "none"
              }
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            Chats
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCreateMenuOpen(false);
              setNotifOpen(false);
              setActiveTab("profile");
              setProfileOpen((prev) => !prev);
            }}
            className={`flex flex-col items-center justify-center gap-1 py-0.5 text-[10.5px] font-medium transition ${
              activeTab === "profile" || profileOpen
                ? "text-neutral-900"
                : "text-neutral-400"
            }`}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill={
                activeTab === "profile" || profileOpen ? "currentColor" : "none"
              }
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            Profile
          </button>
        </nav>
      </motion.div>

      {/* Real-time Toast Alert (product view / new offer / chat) */}
      <AnimatePresence>
        {liveToast && (
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -16 }}
            className="fixed left-1/2 top-3 z-50 flex w-[calc(100%-24px)] max-w-[416px] -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-neutral-200/90 bg-white/95 p-2.5 pl-3.5 shadow-[0_12px_32px_rgba(15,23,42,0.14)] backdrop-blur-xl"
          >
            <button
              type="button"
              onClick={() => {
                const n = liveToast;
                setLiveToast(null);
                if (authToken) void markNotificationRead(authToken, n.id);
                if (
                  (n.notif_type === "offer" ||
                    n.notif_type === "message" ||
                    n.notif_type === "offer_accepted" ||
                    n.notif_type === "offer_rejected") &&
                  n.item_id &&
                  n.buyer_id
                ) {
                  setChatTarget({ itemId: n.item_id, buyerId: n.buyer_id });
                  setActiveTab("chats");
                } else if (n.item_id) {
                  router.push(`/auction/${n.item_id}`);
                }
              }}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  getNotifMeta(liveToast.notif_type).dotClass
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[10.5px] font-bold uppercase tracking-wide text-neutral-500">
                  {getNotifMeta(liveToast.notif_type).label}
                </div>
                <div className="truncate text-[12.5px] font-semibold text-neutral-900">
                  {liveToast.message}
                </div>
              </div>
            </button>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setLiveToast(null)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Notifications Sheet (full-width inside the 440px mobile shell) */}
      <AnimatePresence>
        {notifOpen && (
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setNotifOpen(false)}
            className="fixed inset-0 z-50 bg-neutral-900/35 sm:backdrop-blur-[2px]"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Notifications"
              initial={prefersReducedMotion ? { x: 0 } : { x: "100%" }}
              animate={{ x: 0 }}
              exit={prefersReducedMotion ? { x: 0 } : { x: "100%" }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.26, ease: [0.22, 1, 0.36, 1] }
              }
              onClick={(e) => e.stopPropagation()}
              className="mx-auto flex h-full w-full max-w-[440px] flex-col bg-white shadow-2xl sm:border-x sm:border-neutral-200/70"
            >
              <div className="flex h-14 shrink-0 items-center justify-between border-b border-neutral-100 px-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Back"
                    onClick={() => setNotifOpen(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 transition hover:bg-neutral-100 active:scale-95"
                  >
                    <svg
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m15 18-6-6 6-6" />
                    </svg>
                  </button>
                  <span className="text-[16px] font-bold tracking-tight text-neutral-900">
                    Notifications
                  </span>
                  {unreadCount > 0 && (
                    <span className="rounded-full bg-[#FF827D]/15 px-2 py-0.5 text-[11px] font-bold text-[#e55d57]">
                      {unreadCount} new
                    </span>
                  )}
                </div>

                {unreadCount > 0 && authToken && (
                  <button
                    type="button"
                    onClick={() => {
                      void markAllNotificationsRead(authToken);
                      setUnreadCount(0);
                      setNotifications((prev) =>
                        prev.map((n) => ({ ...n, is_read: true }))
                      );
                    }}
                    className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-[11.5px] font-semibold text-neutral-700 transition hover:bg-neutral-100 active:scale-95"
                  >
                    Mark all read
                  </button>
                )}
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
                {notifications.length === 0 ? (
                  <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-400">
                      <svg
                        width="22"
                        height="22"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 2.5v1" />
                        <path d="M6.5 9.2a5.5 5.5 0 0 1 11 0c0 5.3 2.1 7.2 2.5 7.8H4c.4-.6 2.5-2.5 2.5-7.8Z" />
                        <path d="M10.2 19.5a2 2 0 0 0 3.6 0" />
                      </svg>
                    </div>
                    <p className="mt-3 text-sm font-semibold text-neutral-800">
                      All caught up
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                      You&apos;ll see live alerts here when someone views,
                      bids, or negotiates on your items.
                    </p>
                  </div>
                ) : (
                  notifications.map((n) => {
                    const meta = getNotifMeta(n.notif_type);
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          if (!n.is_read && authToken) {
                            void markNotificationRead(authToken, n.id);
                            setUnreadCount((c) => Math.max(0, c - 1));
                            setNotifications((prev) =>
                              prev.map((x) =>
                                x.id === n.id ? { ...x, is_read: true } : x
                              )
                            );
                          }
                          if (
                            (n.notif_type === "offer" ||
                              n.notif_type === "message" ||
                              n.notif_type === "offer_accepted" ||
                              n.notif_type === "offer_rejected") &&
                            n.item_id &&
                            n.buyer_id
                          ) {
                            setChatTarget({
                              itemId: n.item_id,
                              buyerId: n.buyer_id,
                            });
                            setActiveTab("chats");
                          } else if (n.item_id) {
                            router.push(`/auction/${n.item_id}`);
                          }
                        }}
                        className={`w-full rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${
                          n.is_read
                            ? "border-neutral-200/70 bg-white hover:bg-neutral-50/70"
                            : "border-[#FF827D]/35 bg-[#FF827D]/[0.05] hover:bg-[#FF827D]/[0.08]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta.pillClass}`}
                          >
                            {meta.label}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[10.5px] font-medium text-neutral-400">
                              {new Date(n.created_at).toLocaleTimeString(
                                "en-IN",
                                {
                                  hour: "numeric",
                                  minute: "2-digit",
                                }
                              )}
                            </span>
                            {!n.is_read && (
                              <span
                                className={`h-2 w-2 rounded-full ${meta.dotClass}`}
                              />
                            )}
                          </div>
                        </div>
                        <p className="mt-2 text-[13px] font-medium leading-snug text-neutral-900">
                          {n.message}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
