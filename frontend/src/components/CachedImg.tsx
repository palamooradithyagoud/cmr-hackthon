"use client";

import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { getCachedImageSrc, warmImageUrl } from "@/lib/imageCache";

export interface CachedImgProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src: string;
}

/**
 * Renders an image using an in-memory cached blob URL when available,
 * and warms the cache once without reloading an already-mounted element.
 */
export function CachedImg({
  src,
  alt = "",
  decoding = "async",
  loading = "eager",
  ...rest
}: CachedImgProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (typeof window === "undefined") return src;
    return getCachedImageSrc(src) ?? src;
  });

  useEffect(() => {
    const cached = getCachedImageSrc(src);
    if (cached) {
      setResolvedSrc(cached);
      return;
    }
    setResolvedSrc(src);
    void warmImageUrl(src);
  }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolvedSrc}
      alt={alt}
      decoding={decoding}
      loading={loading}
      {...rest}
    />
  );
}
