"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  approveAiAction,
  clarifyAiInvestigation,
  createAiInvestigation,
  type AiInvestigation,
  type AiMediaDraft,
  type AiProposedAction,
} from "@/lib/api";

interface LocalMediaDraft extends AiMediaDraft {
  id: string;
  previewUrl?: string;
}

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function mapCategoryQuery(category: string | null | undefined): string {
  const norm = (category ?? "").toLowerCase();
  if (norm.includes("phone") || norm.includes("mobile")) return "phones";
  if (norm.includes("metal") || norm.includes("scrap")) return "metal-scrap";
  if (norm.includes("furniture") || norm.includes("wood")) return "furniture";
  if (norm.includes("plastic")) return "plastic";
  if (norm.includes("paper") || norm.includes("book") || norm.includes("cardboard")) {
    return "papers-books";
  }
  return "electronics";
}

export interface AngadiAiViewProps {
  onBack?: () => void;
}

export function AngadiAiView({ onBack }: AngadiAiViewProps) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();

  const [prompt, setPrompt] = useState("");
  const [media, setMedia] = useState<LocalMediaDraft[]>([]);
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const [approvingType, setApprovingType] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<AiProposedAction | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const [active, setActive] = useState<AiInvestigation | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const isTyping = prompt.trim().length > 0;

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    setAttachMenuOpen(false);
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const added: LocalMediaDraft[] = [];
    for (const file of files.slice(0, 5 - media.length)) {
      const dataUrl = await readFileAsDataUrl(file);
      added.push({
        id: crypto.randomUUID(),
        filename: file.name,
        mimeType: file.type || "image/jpeg",
        base64Data: dataUrl,
        previewUrl: file.type.startsWith("image/") ? dataUrl : undefined,
      });
    }
    setMedia((prev) => [...prev, ...added].slice(0, 5));
    e.target.value = "";
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        const dataUrl = await readFileAsDataUrl(blob);
        setMedia((prev) =>
          [
            ...prev,
            {
              id: crypto.randomUUID(),
              filename: `voice-${Date.now()}.webm`,
              mimeType: blob.type || "audio/webm",
              base64Data: dataUrl,
            },
          ].slice(0, 5)
        );
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError("Microphone access denied or unavailable in this browser.");
    }
  }

  async function runInvestigation(textOverride?: string) {
    const desc = (textOverride ?? prompt).trim();
    if (!desc && media.length === 0) return;

    setError(null);
    setSending(true);
    try {
      const inv = await createAiInvestigation({
        description: desc || undefined,
        media: media.map((m) => ({
          filename: m.filename,
          mimeType: m.mimeType,
          base64Data: m.base64Data,
        })),
      });
      setActive(inv);
      setPrompt("");
      setMedia([]);
      setAnswers({});
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not process that request."
      );
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void runInvestigation();
  }

  async function handleClarify(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    const questions = active.clarifyingQuestions ?? [];
    const payload = questions
      .map((q, idx) => ({ question: q, answer: (answers[idx] ?? "").trim() }))
      .filter((a) => a.answer.length > 0);
    if (payload.length === 0) return;

    setClarifying(true);
    setError(null);
    try {
      const updated = await clarifyAiInvestigation(active.id, payload);
      setActive(updated);
      setAnswers({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refine scan.");
    } finally {
      setClarifying(false);
    }
  }

  async function handleApprove(action: AiProposedAction) {
    if (!active) return;
    setApprovingType(action.actionType);
    setError(null);
    try {
      const updated = await approveAiAction(
        active.id,
        action.actionType,
        action.label
      );
      setActive(updated);

      if (action.actionType === "OPEN_REPAIR") {
        openRepairRoute(active);
      } else if (action.actionType === "LIST_AUCTION") {
        openListingRoute(active, "auction");
      } else if (action.actionType === "LIST_SALE") {
        openListingRoute(active, "sale");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action approval failed.");
    } finally {
      setApprovingType(null);
    }
  }

  function openRepairRoute(inv: AiInvestigation) {
    const params = new URLSearchParams({
      item: inv.item.title,
      problem: inv.visionFactsJson?.summary ?? "",
    });
    router.push(`/repair?${params.toString()}`);
  }

  function openListingRoute(inv: AiInvestigation, kind: "auction" | "sale") {
    const resell = inv.decisionRankingJson?.pathways.find(
      (p) => p.pathway === "RESELL"
    );
    const suggestedPrice = Math.max(
      200,
      resell?.estimatedGrossValue ??
        Math.round((inv.decisionRankingJson?.estimatedReplacementCost ?? 2000) * 0.4)
    );
    const params = new URLSearchParams({
      title: inv.item.title,
      description: inv.visionFactsJson?.summary ?? inv.item.title,
      price: String(suggestedPrice),
      category: mapCategoryQuery(inv.item.category),
    });
    router.push(`/${kind}?${params.toString()}`);
  }

  const facts = active?.visionFactsJson;
  const hazards = (facts?.hazardFlags ?? []).filter((h) => h !== "NONE");
  const ranking = active?.decisionRankingJson;
  const research = facts?.researchReport;
  const stakeholders = facts?.matchedStakeholders ?? [];
  const approvedTypes = new Set(
    (active?.approvals ?? []).map((a) => a.actionType)
  );

  return (
    <div className="relative flex min-h-dvh flex-col bg-white pb-28 text-neutral-900">
      {/* Minimal Top Bar with Back Button Only */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-white/95 px-4 backdrop-blur-md">
        <button
          type="button"
          onClick={() => (onBack ? onBack() : router.push("/users"))}
          aria-label="Back"
          className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 active:scale-95"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        {active && (
          <button
            type="button"
            onClick={() => {
              setActive(null);
              setError(null);
            }}
            className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-neutral-700 transition hover:bg-neutral-50 active:scale-95"
          >
            + New
          </button>
        )}
      </header>

      {/* Main Content */}
      <div className="flex flex-1 flex-col space-y-4 px-4 pt-2">
        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {/* Minimal Empty State */}
        {!active && !sending && (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <h1 className="text-[22px] font-semibold tracking-tight text-neutral-900">
              What can I help with?
            </h1>
          </div>
        )}

        {/* Loading State */}
        {sending && (
          <div className="rounded-3xl border border-neutral-200/80 bg-white p-6 text-center shadow-sm">
            <div className="mx-auto h-9 w-9 animate-spin rounded-full border-[3px] border-neutral-200 border-t-[#FF827D]" />
            <p className="mt-3 text-[13px] font-semibold text-neutral-900">
              Analyzing item...
            </p>
          </div>
        )}

        {/* Conversational / Irrelevant Image or Text Reply */}
        {active && !sending && active.state === "CONVERSATION" && (
          <div className="space-y-3">
            <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.04)]">
              <div className="flex items-center gap-2">
                <span className="inline-block rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-neutral-600">
                  {active.inputType === "IRRELEVANT_IMAGE"
                    ? "Image Notice"
                    : active.inputType === "FAREWELL"
                      ? "Goodbye"
                      : "ANGADI AI"}
                </span>
              </div>
              <p className="mt-2.5 text-[13.5px] leading-relaxed text-neutral-800">
                {active.friendlyReply || facts?.summary}
              </p>

              {(active.item?.mediaUrls ?? []).length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {(active.item.mediaUrls ?? []).map((src, idx) => (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      key={idx}
                      src={src}
                      alt="Uploaded preview"
                      className="h-16 w-16 rounded-xl border border-neutral-200 object-cover opacity-75"
                    />
                  ))}
                </div>
              )}

              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {[
                  "Broken ceiling fan",
                  "Old Redmi phone",
                  "10kg copper wire",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void runInvestigation(sample)}
                    className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-[11px] font-medium text-neutral-700 transition hover:bg-neutral-100 active:scale-95"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* Investigation Result View */}
        {active && !sending && active.state !== "CONVERSATION" && (
          <div className="space-y-3.5">
            {/* 1. Primary Diagnosis Card */}
            <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.04)]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-block rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-neutral-600">
                    {active.item.category || "Resource"}
                  </span>
                  <h2 className="mt-1.5 text-[16px] font-bold leading-snug text-neutral-900">
                    {active.item.title}
                  </h2>
                </div>
                <div className="shrink-0 text-right">
                  <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                    {(facts?.conditionGrade ?? active.item.conditionGrade ?? "FAIR").replaceAll("_", " ")}
                  </span>
                  <div className="mt-1 text-[11px] font-medium text-neutral-400">
                    {Math.round((active.confidenceScore ?? 0.8) * 100)}% confidence
                  </div>
                </div>
              </div>

              <p className="mt-2 text-[12.5px] leading-relaxed text-neutral-600">
                {facts?.summary}
              </p>

              {facts?.transcript && (
                <div className="mt-2.5 rounded-xl bg-neutral-50 px-3 py-2 text-[11.5px] text-neutral-600">
                  <span className="font-semibold text-neutral-800">Voice note:</span>{" "}
                  {facts.transcript}
                </div>
              )}

              {hazards.length > 0 && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-900">
                  <div className="font-bold uppercase tracking-wide text-[10.5px] text-amber-800">
                    Safety Alert: {hazards.join(", ").replaceAll("_", " ")}
                  </div>
                  <p className="mt-0.5 leading-relaxed">
                    {facts?.safetyNotice ||
                      "Handle carefully and route through an authorised facility."}
                  </p>
                </div>
              )}

              {/* Quick 1-Tap ANGADI Actions right below summary */}
              <div className="mt-3.5 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => openListingRoute(active, "auction")}
                  className="rounded-xl bg-[#FF827D] px-2.5 py-2 text-[11.5px] font-semibold text-white transition hover:brightness-95 active:scale-95"
                >
                  Auction Item
                </button>
                <button
                  type="button"
                  onClick={() => openListingRoute(active, "sale")}
                  className="rounded-xl border border-neutral-200 bg-neutral-900 px-2.5 py-2 text-[11.5px] font-semibold text-white transition hover:bg-neutral-800 active:scale-95"
                >
                  Sell Direct
                </button>
                <button
                  type="button"
                  onClick={() => openRepairRoute(active)}
                  className="rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-[11.5px] font-semibold text-neutral-800 transition hover:bg-neutral-50 active:scale-95"
                >
                  Find Repair
                </button>
              </div>

              {/* Facts vs Assumptions */}
              <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-2xl bg-neutral-50 p-3">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700">
                    Detected Facts
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11.5px] text-neutral-600">
                    {(facts?.detectedFacts ?? []).map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-2xl bg-neutral-50 p-3">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-amber-700">
                    Assumptions
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11.5px] text-neutral-600">
                    {(active.assumptionsJson ?? []).length === 0 ? (
                      <li>None recorded.</li>
                    ) : (
                      (active.assumptionsJson ?? []).map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))
                    )}
                  </ul>
                </div>
              </div>
            </section>

            {/* 2. Follow-Up Questions (Yes / No) */}
            {(active.clarifyingQuestions ?? []).length > 0 && (
              <form
                onSubmit={handleClarify}
                className="rounded-3xl border border-[#2B285A]/15 bg-[#2B285A]/[0.03] p-4 space-y-3"
              >
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#2B285A]">
                    Quick Check (Refine Accuracy)
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-neutral-500">
                    Answer Yes/No to sharpen INR repair &amp; resale valuation.
                  </p>
                </div>

                {(active.clarifyingQuestions ?? []).slice(0, 4).map((q, idx) => {
                  const selected = answers[idx];
                  return (
                    <div
                      key={idx}
                      className="rounded-2xl border border-neutral-200/80 bg-white p-3 space-y-2"
                    >
                      <p className="text-[12px] font-medium text-neutral-800">{q}</p>
                      <div className="flex gap-2">
                        {(["Yes", "No"] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [idx]: opt }))
                            }
                            className={`flex-1 rounded-xl border py-1.5 text-[12px] font-semibold transition ${
                              selected === opt
                                ? opt === "Yes"
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-neutral-900 bg-neutral-900 text-white"
                                : "border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100"
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}

                <button
                  type="submit"
                  disabled={clarifying || Object.keys(answers).length === 0}
                  className="w-full rounded-xl bg-[#2B285A] py-2.5 text-[12.5px] font-semibold text-white transition hover:brightness-110 disabled:opacity-45"
                >
                  {clarifying ? "Refining recommendations..." : "Refine Valuation"}
                </button>
              </form>
            )}

            {/* 3. Repair vs Replace Market Card */}
            {research && (() => {
              const repairTotal =
                research.repairDiagnostics.estimatedPartsCostUsd +
                research.repairDiagnostics.estimatedLabourCostUsd;
              const replaceBenchmark = ranking?.estimatedReplacementCost ?? 0;
              const cond = facts?.conditionGrade ?? active.item.conditionGrade;
              const criticalHazard =
                hazards.includes("LITHIUM_BATTERY") ||
                hazards.includes("CHEMICAL") ||
                hazards.includes("PRESSURIZED");
              const preferReplace =
                criticalHazard ||
                cond === "SEVERELY_DAMAGED" ||
                (replaceBenchmark > 0 && repairTotal >= replaceBenchmark * 0.65);

              let verdictTitle = "Repair Recommended";
              let verdictBg = "border-emerald-200 bg-emerald-50 text-emerald-900";
              let verdictCopy = `Repairing (~₹${repairTotal.toLocaleString("en-IN")}) costs far less than a new replacement (~₹${replaceBenchmark.toLocaleString("en-IN")}).`;

              if (cond === "EXCELLENT" || cond === "GOOD") {
                verdictTitle = "Ready for Direct Reuse or Sale";
                verdictCopy =
                  "Condition is strong — sell directly or auction on ANGADI without repair spend.";
              } else if (preferReplace) {
                verdictTitle = "Better to Recycle or Replace";
                verdictBg = "border-amber-200 bg-amber-50 text-amber-900";
                verdictCopy = criticalHazard
                  ? "Hazardous components make DIY repair unsafe. Use an authorised recycler."
                  : "Repair cost approaches replacement price; recovering materials or reselling parts makes more sense.";
              }

              return (
                <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.04)] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13px] font-bold text-neutral-900">
                      Repair vs. Replace Valuation
                    </h3>
                    <span className="text-[10.5px] font-medium text-neutral-400">
                      Demand: {research.marketIntelligence.demandLevel}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl bg-neutral-50 p-3">
                      <div className="text-[10.5px] font-medium text-neutral-500">
                        Est. Repair
                      </div>
                      <div className="mt-0.5 text-[18px] font-bold text-neutral-900">
                        ₹{repairTotal.toLocaleString("en-IN")}
                      </div>
                      <div className="mt-1 text-[10.5px] text-neutral-500">
                        Parts ₹{research.repairDiagnostics.estimatedPartsCostUsd.toLocaleString("en-IN")} + Labour ₹{research.repairDiagnostics.estimatedLabourCostUsd.toLocaleString("en-IN")}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-neutral-50 p-3">
                      <div className="text-[10.5px] font-medium text-neutral-500">
                        Resale Range
                      </div>
                      <div className="mt-0.5 text-[15px] font-bold text-emerald-700">
                        {research.marketIntelligence.secondHandValueRangeUsd}
                      </div>
                      <div className="mt-1 text-[10.5px] text-neutral-500">
                        New: {research.marketIntelligence.replacementCostRangeUsd}
                      </div>
                    </div>
                  </div>

                  <div className={`rounded-2xl border p-3 text-[12px] ${verdictBg}`}>
                    <div className="font-bold">{verdictTitle}</div>
                    <p className="mt-0.5 leading-relaxed opacity-90">{verdictCopy}</p>
                  </div>
                </section>
              );
            })()}

            {/* 4. Circular Decision Ranking & CO2 Impact */}
            {ranking && (
              <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.04)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-bold text-neutral-900">
                    Best Circular Pathways
                  </h3>
                  <span className="rounded-full bg-[#2B285A]/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#2B285A]">
                    Top: {ranking.recommendedPathway.replaceAll("_", " ")}
                  </span>
                </div>

                <div className="space-y-2">
                  {ranking.pathways.slice(0, 4).map((p, idx) => (
                    <div
                      key={p.pathway}
                      className={`rounded-2xl border px-3 py-2.5 text-[12px] flex items-center justify-between gap-3 ${
                        idx === 0
                          ? "border-emerald-200 bg-emerald-50/70"
                          : "border-neutral-100 bg-neutral-50/70"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-neutral-900">
                          #{idx + 1} {p.label}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-neutral-500">
                          {p.rationale}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-bold text-emerald-700">
                          {p.score}/100
                        </div>
                        <div className="text-[10.5px] text-neutral-500">
                          ₹{p.netRecoveryValue.toLocaleString("en-IN")} · {p.co2AvoidedKg}kg CO₂
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 5. Matched Local Partners */}
            {stakeholders.length > 0 && (
              <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.04)] space-y-2.5">
                <h3 className="text-[13px] font-bold text-neutral-900">
                  Nearby Verified Partners
                </h3>
                <div className="space-y-2">
                  {stakeholders.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-2xl border border-neutral-100 bg-neutral-50/70 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12.5px] font-semibold text-neutral-900">
                          {s.orgName}
                        </span>
                        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          {s.matchScore}% match
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-neutral-500">
                        {s.stakeholderType} · {s.locationLabel} ({s.distanceKm} km)
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 6. Human-Approved Actions */}
            {(facts?.proposedActions ?? []).length > 0 && (
              <section className="rounded-3xl border border-neutral-200/80 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.04)] space-y-2.5">
                <h3 className="text-[13px] font-bold text-neutral-900">
                  Next Actions (Approve to Execute)
                </h3>
                <div className="grid grid-cols-1 gap-2">
                  {(facts?.proposedActions ?? []).map((action) => {
                    const approved = approvedTypes.has(action.actionType);
                    return (
                      <button
                        key={action.actionType}
                        type="button"
                        disabled={
                          approved || approvingType === action.actionType
                        }
                        onClick={() => setPendingAction(action)}
                        className={`flex items-center justify-between gap-3 rounded-2xl border p-3 text-left transition ${
                          approved
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-neutral-200/80 bg-neutral-50/60 hover:border-[#FF827D]/50 hover:bg-white"
                        }`}
                      >
                        <div>
                          <div className="text-[12.5px] font-semibold">
                            {action.label}
                          </div>
                          <div className="mt-0.5 text-[11px] opacity-75">
                            {action.description}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-xl bg-neutral-900 px-3 py-1.5 text-[11px] font-semibold text-white">
                          {approved ? "Approved" : "Go"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Multimodal Composer Bar anchored at bottom (no bottom navbar in AI Mode) */}
      <div className="pointer-events-none fixed bottom-[max(14px,env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-[440px] -translate-x-1/2 px-4">
        <form
          onSubmit={handleSubmit}
          className="pointer-events-auto relative rounded-[26px] border border-neutral-200/90 bg-white/95 p-2 shadow-[0_8px_28px_rgba(15,23,42,0.10)] backdrop-blur-xl"
        >
          {media.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5 px-1">
              {media.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-1.5 py-1 text-[11px]"
                >
                  {m.previewUrl ? (
                    <img
                      src={m.previewUrl}
                      alt={m.filename}
                      className="h-6 w-6 rounded object-cover"
                    />
                  ) : (
                    <span className="max-w-[110px] truncate text-neutral-700">
                      {m.filename}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setMedia((prev) => prev.filter((x) => x.id !== m.id))
                    }
                    className="text-neutral-400 hover:text-rose-600"
                    aria-label="Remove attachment"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileSelect}
            className="hidden"
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*,audio/*"
            multiple
            onChange={handleFileSelect}
            className="hidden"
          />

          <AnimatePresence>
            {attachMenuOpen && (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => setAttachMenuOpen(false)}
                  className="fixed inset-0 z-10"
                />
                <motion.div
                  initial={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: 8, scale: 0.96 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: 6, scale: 0.96 }
                  }
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute bottom-[calc(100%+10px)] left-0 z-20 grid grid-cols-2 gap-2 rounded-2xl border border-neutral-200/90 bg-white p-2 shadow-[0_12px_32px_rgba(15,23,42,0.12)]"
                >
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex flex-col items-center gap-1.5 rounded-xl px-4 py-2.5 text-neutral-800 transition hover:bg-neutral-50 active:scale-95"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.85"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                      <circle cx="12" cy="13" r="3" />
                    </svg>
                    <span className="text-[11.5px] font-semibold">Camera</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="flex flex-col items-center gap-1.5 rounded-xl px-4 py-2.5 text-neutral-800 transition hover:bg-neutral-50 active:scale-95"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.85"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <circle cx="8.5" cy="10.5" r="1.5" />
                      <path d="m21 16-5-5-6 6-2.5-2.5L3 19" />
                    </svg>
                    <span className="text-[11.5px] font-semibold">Gallery</span>
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>

          <div className="relative z-20 flex items-center gap-1.5">
            {/* Single '+' FAB Button on Left */}
            <button
              type="button"
              onClick={() => setAttachMenuOpen((prev) => !prev)}
              aria-label="Add photo"
              aria-expanded={attachMenuOpen}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-800 transition hover:bg-neutral-200/80 active:scale-95"
            >
              <motion.svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                animate={{ rotate: attachMenuOpen ? 45 : 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
                }
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </motion.svg>
            </button>

            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask anything..."
              className="min-w-0 flex-1 bg-transparent px-2 text-[13.5px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
            />

            {/* Right side: Voice (hides while user is typing) + Send when typing/attached */}
            {!isTyping && (
              <button
                type="button"
                onClick={toggleRecording}
                title={recording ? "Stop recording" : "Voice note"}
                aria-label={recording ? "Stop voice note" : "Record voice note"}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
                  recording
                    ? "bg-rose-500 text-white"
                    : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200/80"
                }`}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {recording ? (
                    <rect
                      x="6"
                      y="6"
                      width="12"
                      height="12"
                      rx="2"
                      fill="currentColor"
                    />
                  ) : (
                    <>
                      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" y1="19" x2="12" y2="22" />
                    </>
                  )}
                </svg>
              </button>
            )}

            {(isTyping || (media.length > 0 && !recording)) && (
              <button
                type="submit"
                disabled={sending}
                aria-label="Send"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FF827D] text-white transition hover:brightness-95 active:scale-95 disabled:opacity-40"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M22 2 11 13" />
                  <path d="m22 2-7 20-4-9-9-4Z" />
                </svg>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {pendingAction && (
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-900/45 p-4 backdrop-blur-[2px]"
          >
            <div className="w-full max-w-[380px] rounded-3xl bg-white p-5 shadow-xl space-y-3">
              <h3 className="text-[16px] font-bold text-neutral-900">
                {pendingAction.label}
              </h3>
              <p className="text-[12.5px] leading-relaxed text-neutral-600">
                {pendingAction.description}
              </p>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-[11.5px] text-amber-800">
                Valuations are market estimates; final prices and repair quotes
                confirm after physical inspection.
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="rounded-xl border border-neutral-200 px-4 py-2 text-[12px] font-semibold text-neutral-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const act = pendingAction;
                    setPendingAction(null);
                    void handleApprove(act);
                  }}
                  className="rounded-xl bg-[#FF827D] px-4 py-2 text-[12px] font-semibold text-white"
                >
                  Confirm &amp; Proceed
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
