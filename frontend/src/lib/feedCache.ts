import {
  type AnnouncementRecord,
  fetchActiveAuctions,
  fetchDirectSaleItems,
  fetchOpenAnnouncements,
  type SellItem,
} from "@/lib/api";
import { warmImageUrls } from "@/lib/imageCache";

const FEED_CACHE_KEY = "angadi_home_feed_v1";

export interface HomeFeedSnapshot {
  auctions: SellItem[];
  directItems: SellItem[];
  announcements: AnnouncementRecord[];
  updatedAt: number;
}

type GlobalWithFeedCache = typeof globalThis & {
  __angadiHomeFeedCache?: HomeFeedSnapshot;
  __angadiHomeFeedPromise?: Promise<HomeFeedSnapshot>;
};

export function readHomeFeedCache(): HomeFeedSnapshot | null {
  if (typeof window === "undefined") return null;
  const g = globalThis as GlobalWithFeedCache;
  if (g.__angadiHomeFeedCache) return g.__angadiHomeFeedCache;

  try {
    const raw = window.sessionStorage.getItem(FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomeFeedSnapshot;
    if (
      parsed &&
      Array.isArray(parsed.auctions) &&
      Array.isArray(parsed.directItems) &&
      Array.isArray(parsed.announcements)
    ) {
      g.__angadiHomeFeedCache = parsed;
      warmImageUrls([
        ...parsed.auctions.map((i) => i.image_url),
        ...parsed.directItems.map((i) => i.image_url),
        ...parsed.announcements.map((a) => a.image_url),
      ]);
      return parsed;
    }
  } catch {
    // ignore storage parse failure
  }
  return null;
}

export function writeHomeFeedCache(
  auctions: SellItem[],
  directItems: SellItem[],
  announcements: AnnouncementRecord[]
): HomeFeedSnapshot {
  const snapshot: HomeFeedSnapshot = {
    auctions,
    directItems,
    announcements,
    updatedAt: Date.now(),
  };
  const g = globalThis as GlobalWithFeedCache;
  g.__angadiHomeFeedCache = snapshot;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(FEED_CACHE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore quota error
    }
    warmImageUrls([
      ...auctions.map((i) => i.image_url),
      ...directItems.map((i) => i.image_url),
      ...announcements.map((a) => a.image_url),
    ]);
  }
  return snapshot;
}

export function getCachedItemById(itemId: string): SellItem | null {
  const cached = readHomeFeedCache();
  if (!cached) return null;
  return (
    cached.auctions.find((i) => i.id === itemId) ??
    cached.directItems.find((i) => i.id === itemId) ??
    null
  );
}

/** Prefetch the unfiltered home feed and warm its images in memory. */
export function prefetchHomeFeed(): Promise<HomeFeedSnapshot> {
  const g = globalThis as GlobalWithFeedCache;
  if (g.__angadiHomeFeedPromise) return g.__angadiHomeFeedPromise;

  const task = Promise.all([
    fetchActiveAuctions().catch(() => [] as SellItem[]),
    fetchDirectSaleItems().catch(() => [] as SellItem[]),
    fetchOpenAnnouncements().catch(() => [] as AnnouncementRecord[]),
  ])
    .then(([auctions, directItems, announcements]) =>
      writeHomeFeedCache(auctions, directItems, announcements)
    )
    .finally(() => {
      g.__angadiHomeFeedPromise = undefined;
    });

  g.__angadiHomeFeedPromise = task;
  return task;
}
