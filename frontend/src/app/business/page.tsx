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

  const [activeTab, setActiveTab] = useState<"announcements" | "tracking">(
    "announcements"
  );
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [businessPledges, setBusinessPledges] = useState<PledgeRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // Form state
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
    setBusinessName(session.user.username);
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
      await createAnnouncement(token, {
        title: title.trim(),
        category,
        required_quantity: qty,
        unit,
        description: description.trim(),
        offered_rate: offeredRate.trim() || null,
        pickup_mode: pickupMode,
        urgency,
        contact_name: contactName.trim(),
        phone: phone.trim(),
        whatsapp_number: effectiveWhatsapp,
        address: address.trim(),
        locality: locality.trim(),
      });

      setTitle("");
      setRequiredQuantity("");
      setOfferedRate("");
      setDescription("");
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
      const updated = await respondToPledge(token, pledgeId, decision);
      setSuccess(
        decision === "accepted"
          ? `Accepted ${updated.quantity} ${updated.announcement_unit || ""} from ${updated.contributor_name}. Progress updated!`
          : decision === "collected"
          ? `Marked ${updated.contributor_name}'s contribution as collected.`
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

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[440px] bg-white px-4 pb-12 pt-4 text-neutral-900 sm:border-x sm:border-neutral-100">
      {/* Header matching ANGADI style */}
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
          className="rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100"
        >
          Logout
        </button>
      </header>

      {/* Symmetric 2-Tab Switcher */}
      <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-neutral-100 p-1">
        <button
          type="button"
          onClick={() => setActiveTab("announcements")}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            activeTab === "announcements"
              ? "bg-white text-neutral-900 shadow-sm"
              : "text-neutral-500 hover:text-neutral-800"
          }`}
        >
          Announcements ({announcements.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("tracking")}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            activeTab === "tracking"
              ? "bg-white text-neutral-900 shadow-sm"
              : "text-neutral-500 hover:text-neutral-800"
          }`}
        >
          Response &amp; Tracking (
          {businessPledges.filter((p) => p.status === "pending").length})
        </button>
      </div>

      {activeTab === "tracking" ? (
        <section className="mt-5 space-y-4">
          {error && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {success && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {success}
            </div>
          )}

          {businessPledges.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 bg-neutral-50/70 p-8 text-center">
              <p className="text-sm font-bold text-neutral-900">
                No Contributions Yet
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-500">
                When users pledge materials toward your announcements, their
                details will appear here for you to Accept or Reject.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {businessPledges.map((pledge) => {
                const isBusy = busyId === pledge.id;
                return (
                  <article
                    key={pledge.id}
                    className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold text-neutral-500">
                          {pledge.announcement_title || "Announcement"}
                        </p>
                        <h3 className="mt-0.5 text-sm font-bold text-neutral-900">
                          {pledge.contributor_name}
                        </h3>
                        <a
                          href={`tel:${pledge.phone}`}
                          className="text-xs font-medium text-emerald-700 underline"
                        >
                          {pledge.phone}
                        </a>
                      </div>

                      <div className="text-right">
                        <span className="inline-block rounded-full bg-neutral-900 px-2.5 py-0.5 text-xs font-semibold text-white">
                          {pledge.quantity} {pledge.announcement_unit || "units"}
                        </span>
                        <span
                          className={`mt-1 block rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold capitalize ${
                            pledge.status === "pending"
                              ? "bg-amber-100 text-amber-800"
                              : pledge.status === "accepted" ||
                                pledge.status === "collected"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-700"
                          }`}
                        >
                          {pledge.status === "pending"
                            ? "Waiting Decision"
                            : pledge.status}
                        </span>
                      </div>
                    </div>

                    {pledge.note && (
                      <p className="mt-2 rounded-xl bg-neutral-50 px-3 py-2 text-xs text-neutral-600">
                        {pledge.note}
                      </p>
                    )}

                    <div className="mt-3 flex gap-2">
                      {pledge.status === "pending" && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handlePledgeDecision(pledge.id, "accepted")
                            }
                            className="flex-1 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                          >
                            Accept Contribution
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handlePledgeDecision(pledge.id, "rejected")
                            }
                            className="flex-1 rounded-xl border border-red-200 bg-red-50 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-60"
                          >
                            Reject
                          </button>
                        </>
                      )}

                      {pledge.status === "accepted" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handlePledgeDecision(pledge.id, "collected")
                          }
                          className="w-full rounded-xl bg-neutral-900 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-60"
                        >
                          Mark as Collected
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <div className="mt-5 space-y-6">
          {error && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {success && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {success}
            </div>
          )}

          {/* Post Announcement Form */}
          <form
            onSubmit={handleCreate}
            className="space-y-3.5 rounded-2xl border border-neutral-200 bg-neutral-50/60 p-4"
          >
            <h2 className="text-sm font-bold text-neutral-900">
              Post Bulk Material Requirement
            </h2>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                Requirement Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Need 500 kg Iron & Steel Scrap"
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-neutral-900"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Urgency
                </label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-neutral-900"
                >
                  <option value="standard">Standard</option>
                  <option value="urgent_48h">Urgent (48h)</option>
                  <option value="ongoing">Ongoing Need</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Required Quantity
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={requiredQuantity}
                  onChange={(e) => setRequiredQuantity(e.target.value)}
                  placeholder="500"
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Unit
                </label>
                <select
                  value={unit}
                  onChange={(e) =>
                    setUnit(e.target.value as (typeof UNITS)[number])
                  }
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-sm outline-none focus:border-neutral-900"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Offered Rate (Optional)
                </label>
                <input
                  type="text"
                  value={offeredRate}
                  onChange={(e) => setOfferedRate(e.target.value)}
                  placeholder="e.g. ₹30/kg"
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Collection Mode
                </label>
                <select
                  value={pickupMode}
                  onChange={(e) => setPickupMode(e.target.value as PickupMode)}
                  className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-neutral-900"
                >
                  <option value="both">Pickup or Drop-off</option>
                  <option value="pickup">Business Will Pick Up</option>
                  <option value="dropoff">Contributor Drops Off</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                Material Details &amp; Notes
              </label>
              <textarea
                required
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Accepted condition, sorting notes, or minimum batch size..."
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-900"
              />
            </div>

            {/* Business Contact Details */}
            <div className="space-y-2.5 rounded-xl border border-neutral-200 bg-white p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                Contact &amp; Pickup Details
              </p>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Contact person name"
                  className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-xs outline-none focus:border-neutral-900"
                />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone number"
                  className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-xs outline-none focus:border-neutral-900"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-neutral-600">
                <input
                  type="checkbox"
                  checked={sameAsPhone}
                  onChange={(e) => setSameAsPhone(e.target.checked)}
                  className="h-3.5 w-3.5 accent-neutral-900"
                />
                <span>WhatsApp number is same as phone number</span>
              </label>

              {!sameAsPhone && (
                <input
                  type="tel"
                  required
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="WhatsApp number"
                  className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-xs outline-none focus:border-neutral-900"
                />
              )}

              <input
                type="text"
                required
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="Locality / Area (e.g. Jeedimetla, Hyderabad)"
                className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-xs outline-none focus:border-neutral-900"
              />
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Full warehouse / shop address"
                className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-xs outline-none focus:border-neutral-900"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-neutral-900 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-60"
            >
              {submitting ? "Posting..." : "Publish Announcement"}
            </button>
          </form>

          {/* My Announcements List */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-neutral-900">
              Your Announcements
            </h2>

            {loadingList ? (
              <p className="py-6 text-center text-xs text-neutral-500">
                Loading announcements...
              </p>
            ) : announcements.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500">
                No announcements posted yet. Create your first bulk requirement
                above!
              </div>
            ) : (
              announcements.map((item) => {
                const pct = Math.min(
                  100,
                  Math.round(
                    (item.fulfilled_quantity / item.required_quantity) * 100
                  )
                );
                const cleanWa = item.whatsapp_number.replace(/[^\d]/g, "");
                const isBusy = busyId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-neutral-700">
                            {item.category}
                          </span>
                          {item.urgency === "urgent_48h" && (
                            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-amber-800">
                              Urgent 48h
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-sm font-bold text-neutral-900">
                          {item.title}
                        </h3>
                      </div>

                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold capitalize ${
                          item.status === "open"
                            ? "bg-emerald-50 text-emerald-700"
                            : item.status === "fulfilled"
                            ? "bg-neutral-900 text-white"
                            : "bg-neutral-100 text-neutral-500"
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>

                    <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                      {item.description}
                    </p>

                    {/* Progress Bar */}
                    <div className="mt-3 rounded-xl bg-neutral-50 p-3">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-neutral-700">
                          {item.fulfilled_quantity} / {item.required_quantity}{" "}
                          {item.unit} collected
                        </span>
                        {item.offered_rate && (
                          <span className="text-emerald-700">
                            {item.offered_rate}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                        <div
                          className="h-full rounded-full bg-neutral-900 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Contact Summary */}
                    <div className="mt-3 space-y-1 text-xs text-neutral-600">
                      <p>
                        <strong className="text-neutral-800">
                          {item.contact_name}
                        </strong>{" "}
                        · {item.phone}
                      </p>
                      <p>
                        {item.locality} — {item.address}
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        Collection:{" "}
                        {item.pickup_mode === "pickup"
                          ? "Business will pick up"
                          : item.pickup_mode === "dropoff"
                          ? "Contributor drops off"
                          : "Pickup or Drop-off"}
                      </p>
                    </div>

                    {/* Queue Info */}
                    <p className="mt-2.5 text-[11px] font-medium text-neutral-500">
                      Queue: {item.queue_count ?? 0} contributor
                      {(item.queue_count ?? 0) === 1 ? "" : "s"} applied (see
                      Response &amp; Tracking tab to accept/reject)
                    </p>

                    {/* Actions */}
                    <div className="mt-3.5 flex flex-wrap gap-2">
                      {cleanWa && (
                        <a
                          href={`https://wa.me/${cleanWa}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-700"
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
                            onClick={() =>
                              handleStatusChange(item.id, "closed")
                            }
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
              })
            )}
          </section>
        </div>
      )}
    </main>
  );
}
