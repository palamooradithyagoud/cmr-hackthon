const MAX_CACHED_IMAGES = 150;

type GlobalWithImageCache = typeof globalThis & {
  __angadiBlobCache?: Map<string, string>;
  __angadiPendingCache?: Map<string, Promise<string | null>>;
};

function getBlobCache(): Map<string, string> {
  const g = globalThis as GlobalWithImageCache;
  if (!g.__angadiBlobCache) {
    g.__angadiBlobCache = new Map<string, string>();
  }
  return g.__angadiBlobCache;
}

function getPendingCache(): Map<string, Promise<string | null>> {
  const g = globalThis as GlobalWithImageCache;
  if (!g.__angadiPendingCache) {
    g.__angadiPendingCache = new Map<string, Promise<string | null>>();
  }
  return g.__angadiPendingCache;
}

function isCacheableImageUrl(src?: string | null): src is string {
  if (!src) return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  return !trimmed.startsWith("blob:") && !trimmed.startsWith("data:");
}

/** Return the in-memory cached blob URL if already fetched, else null. */
export function getCachedImageSrc(src?: string | null): string | null {
  if (!isCacheableImageUrl(src)) return null;
  return getBlobCache().get(src) ?? null;
}

/** Fetch an image once and cache its blob URL in memory across navigations. */
export function warmImageUrl(src?: string | null): Promise<string | null> {
  if (typeof window === "undefined" || !isCacheableImageUrl(src)) {
    return Promise.resolve(null);
  }
  const cache = getBlobCache();
  const existing = cache.get(src);
  if (existing) return Promise.resolve(existing);

  const pending = getPendingCache();
  const inflight = pending.get(src);
  if (inflight) return inflight;

  const task = fetch(src, { cache: "force-cache" })
    .then(async (res) => {
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob.size) return null;
      const objectUrl = URL.createObjectURL(blob);
      if (cache.size >= MAX_CACHED_IMAGES) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey) cache.delete(oldestKey);
      }
      cache.set(src, objectUrl);
      return objectUrl;
    })
    .catch(() => null)
    .finally(() => {
      pending.delete(src);
    });

  pending.set(src, task);
  return task;
}

/** Warm a batch of image URLs in the background without blocking rendering. */
export function warmImageUrls(urls: Array<string | null | undefined>): void {
  if (typeof window === "undefined") return;
  for (const url of urls) {
    if (isCacheableImageUrl(url) && !getBlobCache().has(url)) {
      void warmImageUrl(url);
    }
  }
}
