"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  type AnnouncementRecord,
  createPledge,
  fetchMyPledges,
  fetchOpenAnnouncements,
  type PledgeRecord,
  withdrawPledge,
} from "@/lib/api";
import { readHomeFeedCache } from "@/lib/feedCache";
import { formatOfferedRate } from "@/lib/formatters";
import { getSession } from "@/lib/auth";
import { CachedImg } from "@/components/CachedImg";

export default function AnnouncementsFeedPage() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [activeTab, setActiveTab] = useState<"open" | "my_pledges">("open");

  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [myPledges, setMyPledges] = useState<PledgeRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const [openFormId, setOpenFormId] = useState<string | null>(null);
  const [contributorName, setContributorName] = useState("");
  const [phone, setPhone] = useState("");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useLayoutEffect(() => {
    const cached = readHomeFeedCache();
    if (cached?.announcements?.length) {
      setAnnouncements(cached.announcements);
    }
  }, []);

  const loadData = useCallback(async (accessToken: string) => {
    if (!readHomeFeedCache()?.announcements?.length) {
      setLoadingList(true);
    }
    try {
      const [openList, pledges] = await Promise.all([
        fetchOpenAnnouncements("All", ""),
        fetchMyPledges(accessToken),
      ]);
      setAnnouncements(openList);
      setMyPledges(pledges);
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
    setToken(session.token);
    setContributorName(session.user.full_name?.trim() || "");
    const phoneDigits = session.user.username.replace(/\D/g, "");
    if (phoneDigits.length >= 10 && phoneDigits.length <= 15) {
      setPhone(session.user.username);
    }
    setLoadingAuth(false);
  }, [router]);

  useEffect(() => {
    if (!token) return;
    void loadData(token);
  }, [token, loadData]);

  async function handleSubmitPledge(e: React.FormEvent, ann: AnnouncementRecord) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setSuccess(null);

    const qty = parseFloat(quantity);
    if (Number.isNaN(qty) || qty <= 0) {
      setError("Please enter a valid quantity greater than 0.");
      return;
    }
    if (contributorName.trim().length < 2 || phone.trim().length < 6) {
      setError("Please enter your full name and valid phone number.");
      return;
    }
    if (note.trim().length < 3) {
      setError("Please enter your pickup address or material details.");
      return;
    }

    setSubmittingId(ann.id);
    try {
      const formData = new FormData();
      formData.append("contributor_name", contributorName.trim());
      formData.append("phone", phone.trim());
      formData.append("quantity", String(qty));
      formData.append("note", note.trim());
      if (photoFile) {
        formData.append("image", photoFile);
      }

      await createPledge(token, ann.id, formData);
      setSuccess(
        `Contribution of ${qty} ${ann.unit} submitted! Waiting for ${ann.business_name} to accept.`
      );
      setQuantity("");
      setNote("");
      setPhotoFile(null);
      setOpenFormId(null);
      await loadData(token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit contribution."
      );
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleWithdraw(pledgeId: string) {
    if (!token) return;
    setError(null);
    setSuccess(null);
    setSubmittingId(pledgeId);
    try {
      await withdrawPledge(token, pledgeId);
      setSuccess("Contribution withdrawn.");
      await loadData(token);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to withdraw contribution."
      );
    } finally {
      setSubmittingId(null);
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
      {/* Header */}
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
          Business Announcements
        </span>

        <span className="w-9" aria-hidden="true" />
      </header>

      {/* Tabs */}
      <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-neutral-100 p-1">
        <button
          type="button"
          onClick={() => setActiveTab("open")}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            activeTab === "open"
              ? "bg-white text-neutral-900 shadow-sm"
              : "text-neutral-500 hover:text-neutral-800"
          }`}
        >
          Open Needs ({announcements.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("my_pledges")}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            activeTab === "my_pledges"
              ? "bg-white text-neutral-900 shadow-sm"
              : "text-neutral-500 hover:text-neutral-800"
          }`}
        >
          My Contributions ({myPledges.length})
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mt-4 rounded-2xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs font-medium text-neutral-900">
          {success}
        </div>
      )}

      {activeTab === "open" ? (
        <div className="mt-4 space-y-4">
          {loadingList ? (
            <p className="py-8 text-center text-xs text-neutral-500">
              Loading business requirements...
            </p>
          ) : announcements.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 p-8 text-center text-xs text-neutral-500">
              No open business announcements right now.
            </div>
          ) : (
            <div className="space-y-3.5">
              {announcements.map((ann) => {
                const pct = Math.min(
                  100,
                  Math.round(
                    (ann.fulfilled_quantity / ann.required_quantity) * 100
                  )
                );
                const cleanWa = ann.whatsapp_number.replace(/[^\d]/g, "");
                const isFormOpen = openFormId === ann.id;
                const isBusy = submittingId === ann.id;
                const rateMatch = ann.offered_rate?.match(/\d+(\.\d+)?/);
                const unitRate = rateMatch ? parseFloat(rateMatch[0]) : null;
                const qtyNum = parseFloat(quantity);
                const estimatedPayout =
                  unitRate && !Number.isNaN(qtyNum) && qtyNum > 0
                    ? Math.round(unitRate * qtyNum)
                    : null;
                const myLatestPledge = myPledges.find(
                  (p) => p.announcement_id === ann.id
                );

                return (
                  <article
                    key={ann.id}
                    className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-neutral-700">
                            {ann.category}
                          </span>
                          <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-neutral-600">
                            {ann.queue_count ?? 0} in queue
                          </span>
                          {ann.urgency === "urgent_48h" && (
                            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-amber-800">
                              Urgent 48h
                            </span>
                          )}
                        </div>
                        <h2 className="mt-1.5 text-sm font-bold text-neutral-900">
                          {ann.title}
                        </h2>
                        <p className="text-[11px] font-medium text-neutral-500">
                          Posted by {ann.business_name} · {ann.locality}
                        </p>
                      </div>

                      {formatOfferedRate(ann.offered_rate, ann.unit) && (
                        <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-semibold text-neutral-900">
                          {formatOfferedRate(ann.offered_rate, ann.unit)}
                        </span>
                      )}
                    </div>

                    {ann.image_url && (
                      <CachedImg
                        src={ann.image_url}
                        alt={ann.title}
                        className="mt-2.5 h-36 w-full rounded-xl object-cover"
                      />
                    )}

                    <p className="mt-2 text-xs leading-relaxed text-neutral-600">
                      {ann.description}
                    </p>

                    {/* Quantity Progress */}
                    <div className="mt-3 rounded-xl bg-neutral-50 p-3">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-neutral-800">
                          Needed: {ann.required_quantity} {ann.unit}
                        </span>
                        <span className="text-neutral-500">
                          {ann.fulfilled_quantity} {ann.unit} collected
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                        <div
                          className="h-full rounded-full bg-neutral-900 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Contact & Collection */}
                    <div className="mt-3 space-y-1 text-xs text-neutral-600">
                      <p>
                        Contact:{" "}
                        <strong className="text-neutral-800">
                          {ann.contact_name}
                        </strong>{" "}
                        · {ann.phone}
                      </p>
                      <p>Address: {ann.address}</p>
                      <p className="text-[11px] text-neutral-500">
                        Collection:{" "}
                        {ann.pickup_mode === "pickup"
                          ? "Business will pick up"
                          : ann.pickup_mode === "dropoff"
                          ? "Contributor drops off"
                          : "Pickup or Drop-off"}
                      </p>
                    </div>

                    {myLatestPledge && (
                      <div
                        className={`mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${
                          myLatestPledge.status === "pending"
                            ? "bg-amber-50 text-amber-800"
                            : myLatestPledge.status === "accepted" ||
                              myLatestPledge.status === "collected"
                            ? "bg-neutral-100 text-neutral-900"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        Your contribution ({myLatestPledge.quantity} {ann.unit}):{" "}
                        {myLatestPledge.status === "pending"
                          ? "Waiting for Business Approval"
                          : myLatestPledge.status === "accepted"
                          ? "Accepted by Business!"
                          : myLatestPledge.status === "collected"
                          ? "Collected!"
                          : "Not Accepted (Rejected)"}
                      </div>
                    )}

                    {/* Action Row */}
                    <div className="mt-3.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenFormId(isFormOpen ? null : ann.id)
                        }
                        className="flex-1 rounded-xl bg-neutral-900 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800"
                      >
                        {isFormOpen ? "Close Form" : "Contribute / Pledge"}
                      </button>

                      {cleanWa && (
                        <a
                          href={`https://wa.me/${cleanWa}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-xl border border-neutral-200 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50"
                        >
                          WhatsApp
                        </a>
                      )}
                    </div>

                    {/* Inline Contribute Form */}
                    {isFormOpen && (
                      <form
                        onSubmit={(e) => handleSubmitPledge(e, ann)}
                        className="mt-3 space-y-2.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            required
                            value={contributorName}
                            onChange={(e) => setContributorName(e.target.value)}
                            placeholder="Your name"
                            className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-900"
                          />
                          <input
                            type="tel"
                            required
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="Your phone / WhatsApp"
                            className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-900"
                          />
                        </div>

                        <input
                          type="number"
                          required
                          min="0.1"
                          step="0.01"
                          value={quantity}
                          onChange={(e) => setQuantity(e.target.value)}
                          placeholder={`Quantity you can contribute (in ${ann.unit})`}
                          className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-900"
                        />

                        {estimatedPayout !== null && (
                          <p className="text-xs font-semibold text-neutral-900">
                            Estimated payout: ₹{estimatedPayout.toLocaleString("en-IN")}
                          </p>
                        )}

                        <input
                          type="text"
                          required
                          minLength={3}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Pickup address & material condition (required)"
                          className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-900"
                        />

                        <label className="block cursor-pointer rounded-xl border border-dashed border-neutral-300 bg-white px-3 py-2 text-center text-[11px] font-medium text-neutral-600 hover:border-neutral-400">
                          {photoFile
                            ? `Photo attached: ${photoFile.name}`
                            : "Attach optional photo of material"}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) =>
                              setPhotoFile(e.target.files?.[0] || null)
                            }
                            className="hidden"
                          />
                        </label>

                        <button
                          type="submit"
                          disabled={isBusy}
                          className="w-full rounded-xl bg-neutral-900 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-60"
                        >
                          {isBusy ? "Submitting..." : "Confirm Contribution"}
                        </button>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {myPledges.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 p-8 text-center text-xs text-neutral-500">
              You haven&apos;t contributed to any business announcements yet.
            </div>
          ) : (
            myPledges.map((pledge) => (
              <div
                key={pledge.id}
                className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-neutral-500">
                      {pledge.announcement_title || "Business Announcement"}
                    </p>
                    <span className="text-sm font-bold text-neutral-900">
                      Pledged {pledge.quantity}{" "}
                      {pledge.announcement_unit || "units"}
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      pledge.status === "pending"
                        ? "bg-amber-100 text-amber-800"
                        : pledge.status === "accepted" ||
                          pledge.status === "collected"
                        ? "bg-neutral-900 text-white"
                        : "bg-red-50 text-red-700"
                    }`}
                  >
                    {pledge.status === "pending"
                      ? "Waiting Approval"
                      : pledge.status === "accepted"
                      ? "Accepted"
                      : pledge.status === "collected"
                      ? "Collected"
                      : "Rejected"}
                  </span>
                </div>
                {pledge.photo_url && (
                  <CachedImg
                    src={pledge.photo_url}
                    alt="Material"
                    className="mt-2 h-28 w-full rounded-xl object-cover"
                  />
                )}
                {pledge.pickup_slot && (
                  <p className="mt-2 text-xs font-semibold text-neutral-800">
                    Scheduled Pickup: {pledge.pickup_slot}
                  </p>
                )}
                {pledge.actual_quantity != null && (
                  <p className="mt-1 text-xs font-medium text-neutral-700">
                    Actual Collected: {pledge.actual_quantity}{" "}
                    {pledge.announcement_unit || "units"}
                  </p>
                )}
                {pledge.note && (
                  <p className="mt-1.5 text-xs text-neutral-600">
                    Details: {pledge.note}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between">
                  <p className="text-[11px] text-neutral-400">
                    Contact shared: {pledge.phone}
                  </p>
                  {pledge.status === "pending" && (
                    <button
                      type="button"
                      disabled={submittingId === pledge.id}
                      onClick={() => handleWithdraw(pledge.id)}
                      className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
                    >
                      Withdraw
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </main>
  );
}
