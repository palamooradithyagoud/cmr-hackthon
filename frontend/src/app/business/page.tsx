"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  type AnnouncementRecord,
  type AnnouncementStatus,
  createAnnouncement,
  deleteAnnouncement,
  fetchBusinessPledges,
  fetchMyAnnouncements,
  type PickupMode,
  type PledgeRecord,
  respondToPledge,
  updateAnnouncementStatus,
  type UrgencyLevel,
} from "@/lib/api";
import { formatOfferedRate } from "@/lib/formatters";
import { clearSession, getSession } from "@/lib/auth";

const CATEGORIES = [
  "Metal & Scrap",
  "Furniture",
  "Electronics",
  "Plastic & Paper",
  "Home Appliances",
  "Wood & Construction",
  "General",
];

const UNITS = ["kg", "tons", "units", "liters"] as const;

export default function BusinessPortalPage() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState("Business");
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [businessPledges, setBusinessPledges] = useState<PledgeRecord[]>([]);
  const [pledgeFilter, setPledgeFilter] = useState<
    "all" | "pending" | "accepted" | "collected" | "rejected"
  >("all");
  const [pickupSlots, setPickupSlots] = useState<Record<string, string>>({});
  const [actualWeights, setActualWeights] = useState<Record<string, string>>({});
  const [loadingList, setLoadingList] = useState(false);
  const [showAnnouncementForm, setShowAnnouncementForm] = useState(false);

  // New Announcement form state
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [requiredQuantity, setRequiredQuantity] = useState("");
  const [unit, setUnit] = useState<(typeof UNITS)[number]>("kg");
  const [offeredRate, setOfferedRate] = useState("");
  const [pickupMode, setPickupMode] = useState<PickupMode>("both");
  const [urgency, setUrgency] = useState<UrgencyLevel>("standard");
  const [description, setDescription] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [locality, setLocality] = useState("");
  const [address, setAddress] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAnnouncements = useCallback(async (accessToken: string) => {
    setLoadingList(true);
    try {
      const [list, pledges] = await Promise.all([
        fetchMyAnnouncements(accessToken),
        fetchBusinessPledges(accessToken),
      ]);
      setAnnouncements(list);
      setBusinessPledges(pledges);
      const weightDefaults: Record<string, string> = {};
      for (const p of pledges) {
        if (p.status === "accepted") {
          weightDefaults[p.id] = String(p.actual_quantity ?? p.quantity);
        }
      }
      setActualWeights((prev) => ({ ...weightDefaults, ...prev }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load announcements."
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    const session = getSession();
    if (!session) {
      router.replace("/");
      return;
    }
    if (session.user.role !== "business") {
      router.replace("/users");
      return;
    }
    setToken(session.token);
    setBusinessName(session.user.full_name?.trim() || session.user.username);
    setLoadingAuth(false);
    void loadAnnouncements(session.token);
  }, [router, loadAnnouncements]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setSuccess(null);

    const qty = parseFloat(requiredQuantity);
    if (Number.isNaN(qty) || qty <= 0) {
      setError("Please enter a valid required quantity greater than 0.");
      return;
    }

    const effectiveWhatsapp = (sameAsPhone ? phone : whatsappNumber).trim();
    if (effectiveWhatsapp.length < 6) {
      setError("Please enter a valid WhatsApp / phone number.");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("category", category);
      formData.append("required_quantity", String(qty));
      formData.append("unit", unit);
      formData.append("description", description.trim());
      if (offeredRate.trim()) {
        formData.append("offered_rate", offeredRate.trim());
      }
      formData.append("pickup_mode", pickupMode);
      formData.append("urgency", urgency);
      formData.append("contact_name", contactName.trim());
      formData.append("phone", phone.trim());
      formData.append("whatsapp_number", effectiveWhatsapp);
      formData.append("address", address.trim());
      formData.append("locality", locality.trim());
      if (imageFile) {
        formData.append("image", imageFile);
      }

      await createAnnouncement(token, formData);

      setTitle("");
      setRequiredQuantity("");
      setOfferedRate("");
      setDescription("");
      setImageFile(null);
      setImagePreview(null);
      setShowAnnouncementForm(false);
      setSuccess("Announcement posted! Contributors can now view your requirement.");
      await loadAnnouncements(token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to post announcement."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(id: string, status: AnnouncementStatus) {
    if (!token) return;
    setError(null);
    setBusyId(id);
    try {
      await updateAnnouncementStatus(token, id, status);
      await loadAnnouncements(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status.");
    } finally {
      setBusyId(null);
    }
  }

  async function handlePledgeDecision(
    pledgeId: string,
    decision: "accepted" | "rejected" | "collected"
  ) {
    if (!token) return;
    setError(null);
    setSuccess(null);
    setBusyId(pledgeId);
    try {
      const slot = decision === "accepted" ? pickupSlots[pledgeId] : undefined;
      const parsedWeight =
        decision === "collected" && actualWeights[pledgeId]
          ? parseFloat(actualWeights[pledgeId])
          : undefined;
      const validWeight =
        parsedWeight !== undefined &&
        !Number.isNaN(parsedWeight) &&
        parsedWeight > 0
          ? parsedWeight
          : undefined;

      const updated = await respondToPledge(
        token,
        pledgeId,
        decision,
        slot,
        validWeight
      );
      setSuccess(
        decision === "accepted"
          ? `Accepted ${updated.quantity} ${updated.announcement_unit || ""} from ${updated.contributor_name}. Progress updated!`
          : decision === "collected"
            ? `Marked ${updated.contributor_name}'s contribution as collected (${updated.actual_quantity ?? updated.quantity} ${updated.announcement_unit || ""}).`
            : `Rejected contribution from ${updated.contributor_name}.`
      );
      await loadAnnouncements(token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update contribution."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    setError(null);
    setBusyId(id);
    try {
      await deleteAnnouncement(token, id);
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete announcement."
      );
    } finally {
      setBusyId(null);
    }
  }

  if (loadingAuth) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-[440px] items-center justify-center bg-white text-sm text-neutral-500">
        Loading Business Portal...
      </main>
    );
  }

  const filteredPledges = businessPledges.filter(
    (p) => pledgeFilter === "all" || p.status === pledgeFilter
  );
  const pendingCount = businessPledges.filter(
    (p) => p.status === "pending"
  ).length;
  const acceptedQty = announcements.reduce(
    (s, a) => s + a.fulfilled_quantity,
    0
  );
  const remainingQty = Math.max(
    0,
    announcements.reduce(
      (s, a) => s + (a.required_quantity - a.fulfilled_quantity),
      0
    )
  );

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[440px] bg-white px-4 pb-28 pt-4 text-neutral-900 sm:border-x sm:border-neutral-100">
      {/* Header */}
      <header className="flex h-12 items-center justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
            Business Portal
          </p>
          <h1 className="text-base font-bold tracking-tight text-neutral-900">
            {businessName}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            clearSession();
            router.push("/");
          }}
          className="rounded-full border border-neutral-200 px-3.5 py-1.5 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100"
        >
          Logout
        </button>
      </header>

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs font-medium text-neutral-900">
          {success}
        </div>
      )}

      {/* TOP SECTION: Present Response & Tracking */}
      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold tracking-tight text-neutral-900">
            Present Tracking
          </h2>
        </div>

        {/* Flat 3-Stat Bar */}
        <div className="mt-3 grid grid-cols-3 divide-x divide-neutral-100 border-y border-neutral-100 py-3 text-center">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-400">
              Pending
            </p>
            <p className="mt-0.5 text-lg font-bold text-neutral-900">
              {pendingCount}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-400">
              Accepted
            </p>
            <p className="mt-0.5 text-lg font-bold text-neutral-900">
              {acceptedQty}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-400">
              Remaining
            </p>
            <p className="mt-0.5 text-lg font-bold text-neutral-900">
              {remainingQty}
            </p>
          </div>
        </div>

        {/* Filter Pills */}
        {businessPledges.length > 0 && (
          <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {(
              ["all", "pending", "accepted", "collected", "rejected"] as const
            ).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setPledgeFilter(f)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold capitalize transition ${
                  pledgeFilter === f
                    ? "bg-neutral-900 text-white"
                    : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        )}

        {/* Active Announcements Progress Summary inside Tracking */}
        {announcements.length > 0 && (
          <div id="business-posted-list" className="mt-4 divide-y divide-neutral-100 border-b border-neutral-100">
            {announcements.map((item) => {
              const pct = Math.min(
                100,
                Math.round(
                  (item.fulfilled_quantity / item.required_quantity) * 100
                )
              );
              const cleanWa = item.whatsapp_number.replace(/[^\d]/g, "");
              const isBusy = busyId === item.id;

              return (
                <div key={item.id} className="py-4 first:pt-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-400">
                          {item.category}
                        </span>
                        {item.urgency === "urgent_48h" && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Urgent 48h
                          </span>
                        )}
                      </div>
                      <h3 className="mt-0.5 text-sm font-bold text-neutral-900">
                        {item.title}
                      </h3>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold capitalize ${
                        item.status === "open"
                          ? "bg-neutral-900 text-white"
                          : "bg-neutral-100 text-neutral-600"
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>

                  {item.image_url && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={item.image_url}
                      alt={item.title}
                      className="mt-2.5 h-36 w-full rounded-xl object-cover"
                    />
                  )}

                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                    {item.description}
                  </p>

                  {/* Flat Progress Bar */}
                  <div className="mt-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-neutral-700">
                        {item.fulfilled_quantity} / {item.required_quantity}{" "}
                        {item.unit} collected
                      </span>
                      {formatOfferedRate(item.offered_rate, item.unit) && (
                        <span className="text-neutral-900">
                          {formatOfferedRate(item.offered_rate, item.unit)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-neutral-900 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <p className="mt-2 text-[11.5px] text-neutral-500">
                    {item.contact_name} · {item.phone} · {item.locality}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {cleanWa && (
                      <a
                        href={`https://wa.me/${cleanWa}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-xl border border-neutral-200 px-3 py-1.5 text-[11px] font-semibold text-neutral-800 hover:bg-neutral-50"
                      >
                        WhatsApp
                      </a>
                    )}
                    {item.status === "open" ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleStatusChange(item.id, "fulfilled")
                          }
                          className="rounded-xl bg-neutral-900 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-60"
                        >
                          Mark Fulfilled
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(item.id, "closed")}
                          className="rounded-xl border border-neutral-200 px-3 py-1.5 text-[11px] font-semibold text-neutral-700 disabled:opacity-60"
                        >
                          Close
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(item.id, "open")}
                        className="rounded-xl border border-neutral-200 px-3 py-1.5 text-[11px] font-semibold text-neutral-700 disabled:opacity-60"
                      >
                        Reopen
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDelete(item.id)}
                      className="ml-auto rounded-xl border border-red-200 px-3 py-1.5 text-[11px] font-semibold text-red-600 disabled:opacity-60"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Incoming Contributor Pledges */}
        {loadingList ? null : filteredPledges.length === 0 ? null : (
          <div className="divide-y divide-neutral-100">
            {filteredPledges.map((pledge) => {
              const isBusy = busyId === pledge.id;
              const cleanPhone = pledge.phone.replace(/[^\d]/g, "");
              const pUnit = pledge.announcement_unit || "units";
              const waText = encodeURIComponent(
                pledge.status === "accepted" || pledge.status === "collected"
                  ? `Hi ${pledge.contributor_name}, your ${pledge.quantity} ${pUnit} contribution for "${pledge.announcement_title}" has been accepted by ${businessName}.${pledge.pickup_slot ? ` Pickup slot: ${pledge.pickup_slot}.` : ""}`
                  : pledge.status === "rejected"
                    ? `Hi ${pledge.contributor_name}, thank you for your offer on "${pledge.announcement_title}". Unfortunately we cannot accept it right now.`
                    : `Hi ${pledge.contributor_name}, regarding your ${pledge.quantity} ${pUnit} contribution for "${pledge.announcement_title}".`
              );

              return (
                <article key={pledge.id} className="py-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold text-neutral-400">
                        {pledge.announcement_title || "Announcement"}
                      </p>
                      <h3 className="mt-0.5 text-sm font-bold text-neutral-900">
                        {pledge.contributor_name}
                      </h3>
                      <a
                        href={`tel:${pledge.phone}`}
                        className="text-xs font-medium text-neutral-700 underline"
                      >
                        {pledge.phone}
                      </a>
                    </div>

                    <div className="text-right">
                      <span className="inline-block rounded-full bg-neutral-900 px-2.5 py-0.5 text-xs font-semibold text-white">
                        {pledge.actual_quantity ?? pledge.quantity} {pUnit}
                      </span>
                      <span className="mt-1 block text-[11px] font-semibold capitalize text-neutral-500">
                        {pledge.status === "pending"
                          ? "Waiting Decision"
                          : pledge.status}
                      </span>
                    </div>
                  </div>

                  {pledge.photo_url && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={pledge.photo_url}
                      alt="Contributed item"
                      className="mt-2.5 h-32 w-full rounded-xl object-cover"
                    />
                  )}

                  {pledge.note && (
                    <p className="mt-2 text-xs text-neutral-600">
                      {pledge.note}
                    </p>
                  )}

                  {pledge.pickup_slot && (
                    <p className="mt-1.5 text-xs font-semibold text-neutral-800">
                      Pickup Slot: {pledge.pickup_slot}
                    </p>
                  )}

                  {pledge.status === "pending" && (
                    <div className="mt-3 space-y-2">
                      <input
                        type="text"
                        value={pickupSlots[pledge.id] || ""}
                        onChange={(e) =>
                          setPickupSlots((prev) => ({
                            ...prev,
                            [pledge.id]: e.target.value,
                          }))
                        }
                        placeholder="Pickup slot (optional)"
                        className="h-10 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 text-xs outline-none focus:border-neutral-900 focus:bg-white"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handlePledgeDecision(pledge.id, "accepted")
                          }
                          className="flex-1 rounded-xl bg-neutral-900 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-60"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handlePledgeDecision(pledge.id, "rejected")
                          }
                          className="flex-1 rounded-xl border border-neutral-200 bg-white py-2 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}

                  {pledge.status === "accepted" && (
                    <div className="mt-3 flex items-center gap-2">
                      <input
                        type="number"
                        min="0.1"
                        step="0.01"
                        value={actualWeights[pledge.id] || ""}
                        onChange={(e) =>
                          setActualWeights((prev) => ({
                            ...prev,
                            [pledge.id]: e.target.value,
                          }))
                        }
                        placeholder={`Actual ${pUnit}`}
                        className="h-10 w-28 rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 text-xs font-semibold outline-none focus:border-neutral-900 focus:bg-white"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handlePledgeDecision(pledge.id, "collected")
                        }
                        className="flex-1 rounded-xl bg-neutral-900 py-2.5 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-60"
                      >
                        Mark Collected
                      </button>
                    </div>
                  )}

                  {cleanPhone && (
                    <a
                      href={`https://wa.me/${cleanPhone}?text=${waText}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2.5 block w-full rounded-xl border border-neutral-200 py-2 text-center text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50"
                    >
                      Notify on WhatsApp
                    </a>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom Floating Navigation Bar with Announcement Action */}
      {!showAnnouncementForm && (
        <nav
          aria-label="Business navigation"
          className="fixed bottom-[max(14px,env(safe-area-inset-bottom))] left-1/2 z-30 flex w-[calc(100%-32px)] max-w-[408px] -translate-x-1/2 items-center justify-between gap-2 rounded-[26px] border border-neutral-200/80 bg-white/95 px-3 py-2 shadow-[0_8px_28px_rgba(15,23,42,0.08)] backdrop-blur-xl"
        >
          <button
            type="button"
            onClick={() => {
              setShowAnnouncementForm(false);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 py-0.5 text-[10.5px] font-semibold text-neutral-900"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 3v18h18" />
              <path d="m19 9-5 5-4-4-3 3" />
            </svg>
            Tracking
          </button>

          <button
            type="button"
            onClick={() => {
              setError(null);
              setSuccess(null);
              setShowAnnouncementForm(true);
            }}
            className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#FF827D] px-5 text-xs font-semibold text-white transition hover:brightness-95 active:scale-95"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Announcement
          </button>

          <button
            type="button"
            onClick={() => {
              const el = document.getElementById("business-posted-list");
              if (el) {
                el.scrollIntoView({ behavior: "smooth", block: "start" });
              } else if (token) {
                void loadAnnouncements(token);
              }
            }}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 py-0.5 text-[10.5px] font-medium text-neutral-500 transition hover:text-neutral-900"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m3 11 18-5v12L3 14v-3Z" />
              <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
            </svg>
            Posted ({announcements.length})
          </button>
        </nav>
      )}

      {/* Full-Screen New Announcement Form Overlay */}
      {showAnnouncementForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New Announcement"
          className="fixed inset-y-0 left-1/2 z-50 flex w-full max-w-[440px] -translate-x-1/2 flex-col bg-white sm:border-x sm:border-neutral-100"
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-neutral-100 px-4">
            <button
              type="button"
              aria-label="Back"
              onClick={() => setShowAnnouncementForm(false)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-800 transition hover:bg-neutral-100 active:scale-95"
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
            <h2 className="text-[15px] font-bold tracking-tight text-neutral-900">
              New Announcement
            </h2>
            <span className="w-9" aria-hidden="true" />
          </div>

          <div className="flex-1 overflow-y-auto px-4 pb-10 pt-4">
            {error && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-4">
          {/* Sample Photo (Camera + Gallery) */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-neutral-700">
              Photo
            </label>
            {imagePreview && (
              <div className="mb-2 overflow-hidden rounded-xl border border-neutral-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreview}
                  alt="Requirement preview"
                  className="h-36 w-full object-cover"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 text-xs font-medium text-neutral-700 transition hover:border-neutral-400">
                <span>Camera</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setImageFile(file);
                    setImagePreview(file ? URL.createObjectURL(file) : null);
                  }}
                  className="hidden"
                />
              </label>
              <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 text-xs font-medium text-neutral-700 transition hover:border-neutral-400">
                <span>Gallery</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setImageFile(file);
                    setImagePreview(file ? URL.createObjectURL(file) : null);
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-neutral-700">
              Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Iron & Steel Scrap"
              className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 text-xs font-medium text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Urgency
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 text-xs font-medium text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              >
                <option value="standard">Standard</option>
                <option value="urgent_48h">Urgent (48h)</option>
                <option value="ongoing">Ongoing Need</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Quantity
              </label>
              <input
                type="number"
                required
                min="1"
                step="0.01"
                value={requiredQuantity}
                onChange={(e) => setRequiredQuantity(e.target.value)}
                placeholder="500"
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Unit
              </label>
              <select
                value={unit}
                onChange={(e) =>
                  setUnit(e.target.value as (typeof UNITS)[number])
                }
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Rate (₹/{unit})
              </label>
              <input
                type="text"
                value={offeredRate}
                onChange={(e) => setOfferedRate(e.target.value)}
                placeholder="20"
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-neutral-700">
                Mode
              </label>
              <select
                value={pickupMode}
                onChange={(e) => setPickupMode(e.target.value as PickupMode)}
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 text-xs font-medium text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              >
                <option value="both">Pickup / Drop-off</option>
                <option value="pickup">Pickup</option>
                <option value="dropoff">Drop-off</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-neutral-700">
              Details
            </label>
            <textarea
              required
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Condition, sorting, or batch notes"
              className="w-full rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
            />
          </div>

          {/* Contact */}
          <div className="space-y-3 border-t border-neutral-100 pt-4">
            <p className="text-xs font-semibold text-neutral-700">
              Contact
            </p>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Name"
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone"
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-neutral-600">
              <input
                type="checkbox"
                checked={sameAsPhone}
                onChange={(e) => setSameAsPhone(e.target.checked)}
                className="h-3.5 w-3.5 accent-neutral-900"
              />
              <span>Same WhatsApp number</span>
            </label>

            {!sameAsPhone && (
              <input
                type="tel"
                required
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="WhatsApp number"
                className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
              />
            )}

            <input
              type="text"
              required
              value={locality}
              onChange={(e) => setLocality(e.target.value)}
              placeholder="Locality / Area"
              className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
            />
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Address"
              className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="h-12 w-full rounded-xl bg-neutral-900 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.99] disabled:opacity-60"
          >
            {submitting ? "Posting..." : "Publish Announcement"}
          </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
