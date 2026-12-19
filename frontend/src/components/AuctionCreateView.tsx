"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { createSellItem, loginWithUsername } from "@/lib/api";
import { getSession, saveSession } from "@/lib/auth";
import {
  AUCTION_CATEGORIES,
  CategoryIcon,
  type CategoryId,
} from "@/components/CategoryIcons";

interface PhotoPreview {
  id: string;
  url: string;
  name: string;
  file: File;
}

const MAX_PHOTOS = 5;
const STEP_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Generates a clean fallback PNG image when user publishes without selecting a file. */
async function createFallbackPhoto(titleText: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#F4F4F5";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#FF827D";
    ctx.beginPath();
    ctx.arc(240, 200, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#BBA5FF";
    ctx.beginPath();
    ctx.arc(380, 240, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#63EDD3";
    ctx.beginPath();
    ctx.arc(260, 300, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#171717";
    ctx.font = "600 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(titleText.slice(0, 32) || "ANGADI Auction", 320, 410);
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not create image"))),
      "image/png"
    );
  });
  return new File([blob], "auction-item.png", { type: "image/png" });
}

export interface AuctionCreateViewProps {
  mode?: "auction" | "direct_sale";
}

export function AuctionCreateView({ mode = "auction" }: AuctionCreateViewProps) {
  const isDirectSale = mode === "direct_sale";
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<PhotoPreview[]>([]);

  const [step, setStep] = useState<1 | 2>(1);
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | null>(
    null
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [photos, setPhotos] = useState<PhotoPreview[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [published, setPublished] = useState(false);

  photosRef.current = photos;

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const preTitle = params.get("title");
      const preDesc = params.get("description");
      const prePrice = params.get("price");
      const preCat = params.get("category") as CategoryId | null;
      if (preCat && AUCTION_CATEGORIES.some((c) => c.id === preCat)) {
        setSelectedCategory(preCat);
        setStep(2);
      }
      if (preTitle) setTitle(preTitle);
      if (preDesc) setDescription(preDesc);
      if (prePrice) setPrice(prePrice);
    }
    return () => {
      for (const photo of photosRef.current) {
        URL.revokeObjectURL(photo.url);
      }
    };
  }, []);

  const selectedItem = AUCTION_CATEGORIES.find(
    (c) => c.id === selectedCategory
  );

  const handleBack = () => {
    setError(null);
    if (step === 2) {
      setStep(1);
      return;
    }
    router.push("/users");
  };

  const handleAddPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const remaining = MAX_PHOTOS - photos.length;
    const picked = Array.from(files).slice(0, remaining);
    const nextPreviews: PhotoPreview[] = picked.map((file, idx) => ({
      id: `${Date.now()}-${idx}-${file.name}`,
      url: URL.createObjectURL(file),
      name: file.name,
      file,
    }));

    setPhotos((prev) => [...prev, ...nextPreviews]);
    e.target.value = "";
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handlePublish = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (title.trim().length < 3) {
      setError("Please enter an item title (at least 3 characters).");
      return;
    }
    if (description.trim().length < 5) {
      setError("Please add a short description.");
      return;
    }
    const numericPrice = Number(price);
    if (!price.trim() || Number.isNaN(numericPrice) || numericPrice <= 0) {
      setError("Please enter a valid starting price.");
      return;
    }

    setSubmitting(true);
    try {
      let session = getSession();
      if (!session?.token) {
        const auth = await loginWithUsername("guest@angadi.app", "user");
        saveSession(auth.access_token, auth.user);
        session = { token: auth.access_token, user: auth.user };
      }

      const uploadFile =
        photos.length > 0
          ? photos[0].file
          : await createFallbackPhoto(title.trim());

      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("description", description.trim());
      formData.append("category", selectedItem?.label || "General");
      formData.append("base_price", String(numericPrice));
      formData.append("listing_type", mode);
      formData.append("image", uploadFile);

      await createSellItem(session.token, formData);
      setPublished(true);
      window.setTimeout(() => {
        router.push("/users");
      }, 900);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isDirectSale
            ? "Failed to publish sale listing."
            : "Failed to publish auction."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : { duration: 0.24, ease: STEP_EASE }
      }
      className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col bg-white px-4 pt-4 pb-[max(24px,env(safe-area-inset-bottom))] text-neutral-900 sm:border-x sm:border-neutral-100"
    >
      {/* Top Bar */}
      <header className="flex h-12 items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          aria-label={step === 2 ? "Back to categories" : "Back to home"}
          className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-800 transition hover:bg-neutral-100 active:scale-95"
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
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <span className="text-[15px] font-semibold tracking-tight text-neutral-900">
          {isDirectSale ? "Create Sale" : "Create Auction"}
        </span>

        <span className="w-9 text-right text-xs font-medium text-neutral-400">
          {step}/2
        </span>
      </header>

      {/* Progress Line */}
      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-neutral-100">
        <motion.div
          className="h-full rounded-full bg-neutral-900"
          initial={false}
          animate={{ width: step === 1 ? "50%" : "100%" }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.28, ease: STEP_EASE }
          }
        />
      </div>

      {/* Step Content */}
      <div className="flex flex-1 flex-col overflow-x-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {step === 1 ? (
            <motion.div
              key="step-1"
              initial={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: -16 }
              }
              animate={{ opacity: 1, x: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: -16 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.22, ease: STEP_EASE }
              }
              className="flex flex-1 flex-col"
            >
              <div className="mt-5">
                <h1 className="text-xl font-semibold tracking-tight text-neutral-900">
                  Select a category
                </h1>
                <p className="mt-1 text-sm text-neutral-500">
                  {isDirectSale
                    ? "Choose what you want to list for direct sale"
                    : "Choose what you want to put up for auction"}
                </p>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-3">
                {AUCTION_CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`relative flex flex-col items-center justify-center gap-2.5 rounded-2xl border px-3 py-5 transition active:scale-[0.98] ${
                        active
                          ? "border-neutral-900 bg-neutral-50/70"
                          : "border-neutral-200/80 bg-white hover:border-neutral-300"
                      }`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute right-3 top-3 flex h-4 w-4 items-center justify-center rounded-full bg-neutral-900 text-white"
                        >
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                      )}

                      <CategoryIcon id={cat.id} size={28} />
                      <span className="text-[13px] font-medium tracking-[-0.01em] text-neutral-900">
                        {cat.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-auto pt-8">
                <button
                  type="button"
                  disabled={!selectedCategory}
                  onClick={() => {
                    if (selectedCategory) setStep(2);
                  }}
                  className={`flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold transition active:scale-[0.99] ${
                    selectedCategory
                      ? "bg-neutral-900 text-white hover:bg-neutral-800"
                      : "cursor-not-allowed bg-neutral-100 text-neutral-400"
                  }`}
                >
                  {selectedItem
                    ? `Continue with ${selectedItem.label}`
                    : "Continue"}
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.form
              key="step-2"
              onSubmit={handlePublish}
              noValidate
              initial={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: 16 }
              }
              animate={{ opacity: 1, x: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: 16 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.22, ease: STEP_EASE }
              }
              className="flex flex-1 flex-col"
            >
              {/* Selected category badge */}
              {selectedItem && (
                <div className="mt-5 flex items-center justify-between rounded-2xl border border-neutral-200/80 bg-neutral-50/70 px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <CategoryIcon id={selectedItem.id} size={20} />
                    <span className="text-sm font-medium text-neutral-900">
                      {selectedItem.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPublished(false);
                      setStep(1);
                    }}
                    className="text-xs font-medium text-[#FF827D] transition hover:opacity-80"
                  >
                    Change
                  </button>
                </div>
              )}

              <div className="mt-5 space-y-4">
                {/* 1. Item Title */}
                <div>
                  <label
                    htmlFor="auction-title"
                    className="mb-1.5 block text-xs font-medium text-neutral-700"
                  >
                    Item title
                  </label>
                  <input
                    id="auction-title"
                    type="text"
                    maxLength={80}
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      setPublished(false);
                    }}
                    placeholder="e.g. iPhone 14 Pro 256GB"
                    className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-neutral-900 focus:bg-white"
                  />
                </div>

                {/* 2. Short Description */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="auction-description"
                      className="block text-xs font-medium text-neutral-700"
                    >
                      Short description
                    </label>
                    <span className="text-[11px] text-neutral-400">
                      {description.length}/160
                    </span>
                  </div>
                  <textarea
                    id="auction-description"
                    rows={3}
                    maxLength={160}
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      setPublished(false);
                    }}
                    placeholder="Describe condition, age, or key details..."
                    className="w-full resize-none rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 py-2.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-neutral-900 focus:bg-white"
                  />
                </div>

                {/* 3. Price */}
                <div>
                  <label
                    htmlFor="auction-price"
                    className="mb-1.5 block text-xs font-medium text-neutral-700"
                  >
                    {isDirectSale ? "Sale price" : "Starting price"}
                  </label>
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-3.5 text-sm font-semibold text-neutral-500">
                      ₹
                    </span>
                    <input
                      id="auction-price"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      step="any"
                      value={price}
                      onChange={(e) => {
                        setPrice(e.target.value);
                        setPublished(false);
                      }}
                      placeholder="0"
                      className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 pl-8 pr-3.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-neutral-900 focus:bg-white"
                    />
                  </div>
                </div>

                {/* 4. Photos */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-neutral-700">
                      Photos
                    </span>
                    <span className="text-[11px] text-neutral-400">
                      {photos.length}/{MAX_PHOTOS}
                    </span>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleAddPhotos}
                    className="hidden"
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleAddPhotos}
                    className="hidden"
                  />

                  <div className="grid grid-cols-3 gap-2.5">
                    {photos.map((photo) => (
                      <div
                        key={photo.id}
                        className="relative aspect-square overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-100"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.url}
                          alt={photo.name}
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          aria-label={`Remove ${photo.name}`}
                          onClick={() => handleRemovePhoto(photo.id)}
                          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-neutral-900/80 text-white transition hover:bg-neutral-900"
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      </div>
                    ))}

                    {photos.length < MAX_PHOTOS && (
                      <>
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-neutral-300 bg-neutral-50/70 text-neutral-600 transition hover:border-neutral-400 hover:bg-neutral-100/70 active:scale-[0.98]"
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
                            aria-hidden="true"
                          >
                            <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                            <circle cx="12" cy="13" r="3" />
                          </svg>
                          <span className="text-[11px] font-medium">
                            Camera
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-neutral-300 bg-neutral-50/70 text-neutral-500 transition hover:border-neutral-400 hover:bg-neutral-100/70 active:scale-[0.98]"
                        >
                          <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <rect x="3" y="5" width="18" height="14" rx="2" />
                            <circle cx="8.5" cy="10.5" r="1.5" />
                            <path d="m21 16-5-5-6 6-2.5-2.5L3 19" />
                          </svg>
                          <span className="text-[11px] font-medium">
                            Gallery
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="mt-4 rounded-xl bg-[#FF827D]/15 px-3.5 py-2 text-xs font-medium text-red-700"
                >
                  {error}
                </p>
              )}

              {published && (
                <div
                  role="status"
                  className="mt-4 flex items-center justify-between rounded-xl bg-[#63EDD3]/25 px-3.5 py-2.5 text-xs font-medium text-teal-950"
                >
                  <span>
                    {isDirectSale
                      ? "Sale listing published!"
                      : "Auction published live!"}
                  </span>
                  <button
                    type="button"
                    onClick={() => router.push("/my-auctions")}
                    className="font-semibold underline underline-offset-2"
                  >
                    View My Listings
                  </button>
                </div>
              )}

              <div className="mt-auto pt-6">
                <button
                  type="submit"
                  disabled={submitting}
                  className={`relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-sm font-semibold text-white transition-colors duration-300 active:scale-[0.99] ${
                    submitting
                      ? "cursor-wait bg-emerald-600"
                      : "bg-neutral-900 hover:bg-neutral-800"
                  }`}
                >
                  {submitting && (
                    <motion.span
                      aria-hidden="true"
                      className="absolute inset-0 bg-emerald-400/35"
                      initial={{ x: "-100%" }}
                      animate={{ x: "100%" }}
                      transition={{
                        duration: 1.0,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2">
                    {submitting && (
                      <svg
                        className="h-4 w-4 animate-spin"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle
                          className="opacity-30"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="3"
                        />
                        <path
                          className="opacity-95"
                          fill="currentColor"
                          d="M4 12a8 8 0 0 1 8-8v3a5 5 0 0 0-5 5H4Z"
                        />
                      </svg>
                    )}
                    {submitting
                      ? "Publishing..."
                      : isDirectSale
                        ? "Publish Sale"
                        : "Publish Auction"}
                  </span>
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
