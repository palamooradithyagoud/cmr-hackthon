"use client";

import { useEffect, useState } from "react";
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
  ANGADI_CATEGORIES,
  CategoryIcon,
  type CategoryId,
} from "@/components/CategoryIcons";

type BottomTab = "home" | "favorites" | "chats" | "profile";

const FEATURED_SLOTS = Array.from({ length: 3 }, (_, i) => i);
const POPULAR_SLOTS = Array.from({ length: 5 }, (_, i) => i);
const SEARCH_TOPICS = ANGADI_CATEGORIES.map((c) => c.searchTerm);

const DRAWER_MENU_ITEMS = [
  "About ANGADI",
  "My Listings",
  "My Auctions",
  "Reset Password",
  "Help desk",
];

export function AngadiHomeSkeleton() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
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

  useEffect(() => {
    if (!profileOpen && !createMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setProfileOpen(false);
        setCreateMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [profileOpen, createMenuOpen]);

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

          {/* Avatar box + Name/ID placeholder slots */}
          <div className="mt-5">
            <div className="h-[92px] w-[92px] rounded-2xl border border-dashed border-white/30 bg-white/10" />
            <div className="mt-4 space-y-2">
              <div className="h-3.5 w-36 rounded-full bg-white/85" />
              <div className="h-3.5 w-24 rounded-full bg-white/85" />
              <div className="h-2.5 w-28 rounded-full bg-white/35" />
            </div>
          </div>

          {/* Menu list matching the clean spacing & typography of the reference */}
          <nav aria-label="Profile navigation" className="mt-8 space-y-5">
            {DRAWER_MENU_ITEMS.map((item) => (
              <button
                key={item}
                type="button"
                className="block w-full text-left text-[15px] font-medium text-white/95 transition hover:text-white"
              >
                {item}
              </button>
            ))}
          </nav>

          {/* Divider + Logout */}
          <div className="mt-6 border-t border-white/15 pt-5">
            <button
              type="button"
              onClick={() => router.push("/")}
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
            : "min-h-dvh overflow-x-clip pb-28"
        }`}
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

          {/* Notification bell + badge */}
          <button
            type="button"
            aria-label="Notifications"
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
            <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-neutral-900 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
              1
            </span>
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

          {/* Auction carousel boxes */}
          <section className="pt-6">
            <div className="flex items-center justify-between px-4">
              <h2 className="text-[15px] font-semibold tracking-tight text-neutral-900">
                Auction
              </h2>
              <button
                type="button"
                className="text-xs font-medium text-[#FF827D] transition hover:opacity-80"
              >
                View All
              </button>
            </div>

            <div className="no-scrollbar mt-3 flex gap-3 overflow-x-auto px-4 pb-1">
              {FEATURED_SLOTS.map((slot) => (
                <article key={slot} className="w-[228px] shrink-0">
                  {/* Image placeholder box */}
                  <div className="relative h-[122px] w-full rounded-2xl border border-dashed border-neutral-200 bg-neutral-100/90 p-2.5">
                    <div className="h-5 w-16 rounded-md bg-white/90 shadow-2xs" />
                  </div>
                  {/* Title + subtitle placeholder boxes */}
                  <div className="mt-2.5 space-y-1.5 px-0.5">
                    <div className="h-3.5 w-40 rounded-full bg-neutral-200/90" />
                    <div className="h-2.5 w-32 rounded-full bg-neutral-100" />
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Popular list item boxes */}
          <section className="px-4 pt-6">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-neutral-900">
                Popular
              </h2>
            </div>

            <div className="mt-3 space-y-3">
              {POPULAR_SLOTS.map((slot) => (
                <article
                  key={slot}
                  className="flex gap-3 rounded-2xl border border-neutral-100 bg-white p-2.5 shadow-[0_2px_12px_rgba(15,23,42,0.04)]"
                >
                  {/* Thumbnail placeholder box */}
                  <div className="h-[88px] w-[88px] shrink-0 rounded-xl border border-dashed border-neutral-200 bg-neutral-100/90" />

                  {/* Content boxes */}
                  <div className="flex flex-1 flex-col justify-between py-0.5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="h-3.5 w-28 rounded-full bg-neutral-200/90" />
                        <div className="h-2.5 w-8 rounded-full bg-neutral-100" />
                      </div>
                      <div className="mt-2 h-3 w-24 rounded-full bg-neutral-100" />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <div className="h-3 w-3 rounded-full bg-neutral-200/80" />
                        <div className="h-2.5 w-20 rounded-full bg-neutral-100" />
                      </div>
                      <div className="h-3.5 w-16 rounded-full bg-neutral-200/90" />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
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

        {/* Auction / Sale two-option popup above the '+' pill */}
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
              className="pointer-events-auto absolute bottom-[max(84px,calc(env(safe-area-inset-bottom)+70px))] left-1/2 grid w-[256px] -translate-x-1/2 grid-cols-2 gap-2.5"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  router.push("/auction");
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200/90 bg-white px-3 py-3.5 text-center shadow-[0_8px_24px_rgba(15,23,42,0.10)] transition hover:border-neutral-300 active:scale-[0.97]"
              >
                <svg
                  width="22"
                  height="22"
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
                <span className="text-[13px] font-semibold text-neutral-900">
                  Auction
                </span>
                <span className="text-[11px] text-neutral-400">
                  Live bidding
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  setCreateToast("Sale");
                }}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200/90 bg-white px-3 py-3.5 text-center shadow-[0_8px_24px_rgba(15,23,42,0.10)] transition hover:border-neutral-300 active:scale-[0.97]"
              >
                <svg
                  width="22"
                  height="22"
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
                <span className="text-[13px] font-semibold text-neutral-900">
                  Sale
                </span>
                <span className="text-[11px] text-neutral-400">
                  Fixed price
                </span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <nav
          aria-label="Bottom navigation"
          className={`absolute bottom-[max(14px,env(safe-area-inset-bottom))] left-1/2 grid w-[calc(100%-32px)] max-w-[408px] -translate-x-1/2 grid-cols-5 items-center rounded-[26px] border border-neutral-200/80 bg-white/95 px-2.5 py-2 shadow-[0_8px_28px_rgba(15,23,42,0.08)] backdrop-blur-xl ${
            profileOpen ? "pointer-events-none" : "pointer-events-auto"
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
              setActiveTab("favorites");
              setProfileOpen(false);
              setCreateMenuOpen(false);
            }}
            className={`flex flex-col items-center justify-center gap-1 py-0.5 text-[10.5px] font-medium transition ${
              activeTab === "favorites" && !profileOpen
                ? "text-neutral-900"
                : "text-neutral-400"
            }`}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill={
                activeTab === "favorites" && !profileOpen
                  ? "currentColor"
                  : "none"
              }
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
            Favorites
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
              setProfileOpen(false);
              setCreateMenuOpen(false);
            }}
            className={`flex flex-col items-center justify-center gap-1 py-0.5 text-[10.5px] font-medium transition ${
              activeTab === "chats" && !profileOpen
                ? "text-neutral-900"
                : "text-neutral-400"
            }`}
          >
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
    </div>
  );
}
