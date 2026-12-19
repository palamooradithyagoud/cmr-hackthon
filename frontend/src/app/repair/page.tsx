"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { findRepairShops, type RepairSearchResult } from "@/lib/api";
import { getSession } from "@/lib/auth";

export default function RepairPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [itemName, setItemName] = useState("");
  const [problemDescription, setProblemDescription] = useState("");
  const [locationText, setLocationText] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [locating, setLocating] = useState(false);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<RepairSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const session = getSession();
    if (!session) {
      router.replace("/");
      return;
    }
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const preItem = params.get("item");
      const preProblem = params.get("problem");
      if (preItem) setItemName(preItem);
      if (preProblem) setProblemDescription(preProblem);
    }
    setToken(session.token);
    setLoadingAuth(false);
  }, [router]);

  function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    setImageFile(file);
    setImagePreview(file ? URL.createObjectURL(file) : null);
  }

  function handleDetectLocation() {
    setError(null);
    if (!navigator.geolocation) {
      setError("Geolocation is not supported. Enter your area or city below.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError("Location permission denied. Enter your area or city below.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);

    if (!coords && !locationText.trim()) {
      setError("Please tap 'Use Current GPS Location' or enter your area/city.");
      return;
    }

    setSearching(true);
    try {
      const formData = new FormData();
      formData.append("item_name", itemName.trim());
      formData.append("problem_description", problemDescription.trim());
      if (coords) {
        formData.append("lat", String(coords.lat));
        formData.append("lng", String(coords.lng));
      }
      if (locationText.trim()) {
        formData.append("location_text", locationText.trim());
      }
      if (imageFile) {
        formData.append("image", imageFile);
      }

      const data = await findRepairShops(token, formData);
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to search repair shops."
      );
    } finally {
      setSearching(false);
    }
  }

  if (loadingAuth) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-[440px] items-center justify-center bg-white text-sm text-neutral-500">
        Loading...
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[440px] bg-white px-4 pb-12 pt-4 text-neutral-900 sm:border-x sm:border-neutral-100">
      {/* Header matching ANGADI style */}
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

        <span className="text-[15px] font-semibold tracking-tight text-neutral-900">
          Repair
        </span>

        <span className="w-9" aria-hidden="true" />
      </header>

      <p className="mt-2 text-center text-xs text-neutral-500">
        Upload a photo and describe the issue to find real nearby repair shops
        sorted nearest-first.
      </p>

      {error && (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Repair Form */}
      <form
        onSubmit={handleSubmit}
        className="mt-5 space-y-4 rounded-2xl border border-neutral-200/90 bg-neutral-50/50 p-4"
      >
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            Item Photo
          </label>
          {imagePreview && (
            <div className="mt-1.5 overflow-hidden rounded-2xl border border-neutral-200 bg-white p-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePreview}
                alt="Broken item preview"
                className="h-36 w-full rounded-xl object-cover"
              />
            </div>
          )}
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 bg-white px-3 py-3 text-xs font-medium text-neutral-700 transition hover:border-neutral-400 active:scale-[0.98]">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                <circle cx="12" cy="13" r="3" />
              </svg>
              <span>Camera</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleImageChange}
                className="hidden"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 bg-white px-3 py-3 text-xs font-medium text-neutral-700 transition hover:border-neutral-400 active:scale-[0.98]">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <circle cx="8.5" cy="10.5" r="1.5" />
                <path d="m21 16-5-5-6 6-2.5-2.5L3 19" />
              </svg>
              <span>Gallery</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageChange}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            Item Name
          </label>
          <input
            type="text"
            required
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="e.g. LG Fridge, Phone, Chair"
            className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-neutral-900"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            Problem Description
          </label>
          <textarea
            required
            rows={2}
            value={problemDescription}
            onChange={(e) => setProblemDescription(e.target.value)}
            placeholder="What is broken or not working?"
            className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-neutral-900"
          />
        </div>

        <div className="space-y-2 rounded-xl border border-neutral-200 bg-white p-3">
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            Your Locality
          </label>
          <button
            type="button"
            disabled={locating}
            onClick={handleDetectLocation}
            className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-100"
          >
            {locating
              ? "Detecting GPS..."
              : coords
              ? `GPS Locked (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`
              : "Use My Current GPS Location"}
          </button>

          <input
            type="text"
            value={locationText}
            onChange={(e) => {
              setLocationText(e.target.value);
              if (e.target.value.trim()) setCoords(null);
            }}
            placeholder="Or enter area / city (e.g. Kompally, Hyderabad)"
            className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-xs outline-none focus:border-neutral-900"
          />
        </div>

        <button
          type="submit"
          disabled={searching}
          className="w-full rounded-xl bg-neutral-900 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-60"
        >
          {searching ? "Searching Nearby Shops..." : "Find Nearby Repair Shops"}
        </button>
      </form>

      {/* Results */}
      {result && (
        <section className="mt-6 space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3">
            <div>
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-500">
                Detected Service
              </p>
              <p className="text-xs font-bold text-neutral-900">
                {result.detected_service}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-neutral-900 px-2.5 py-1 text-[10.5px] font-semibold text-white">
                Within {result.search_radius_km} km
              </span>
              <span className="rounded-full bg-white px-2.5 py-1 text-[10.5px] font-semibold text-neutral-700">
                {result.shops.length} shop{result.shops.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>

          {result.shops.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500">
              <p>No mapped shops found right now.</p>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${result.detected_service} near ${
                    coords
                      ? `${coords.lat},${coords.lng}`
                      : result.location_label
                  }`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-block rounded-xl bg-neutral-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Search Directly on Google Maps
              </a>
            </div>
          ) : (
            <div className="space-y-3">
              {result.shops.map((shop, idx) => (
                <div
                  key={`${shop.name}-${idx}`}
                  className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-neutral-900">
                      {idx + 1}. {shop.name}
                    </h3>
                    <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-700">
                      {shop.distance_km} km
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                    {shop.address}
                  </p>

                  {shop.phone && (
                    <a
                      href={`tel:${shop.phone}`}
                      className="mt-2 inline-block text-xs font-semibold text-neutral-900 underline"
                    >
                      Call: {shop.phone}
                    </a>
                  )}

                  <a
                    href={shop.google_maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 block w-full rounded-xl border border-neutral-200 bg-neutral-50 py-2 text-center text-xs font-semibold text-neutral-800 transition hover:bg-neutral-100"
                  >
                    Open in Google Maps
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
