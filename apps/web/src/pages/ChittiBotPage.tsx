import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Gavel,
  Globe,
  History,
  Loader2,
  MapPin,
  Mic,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AGENT_NAME,
  type DecisionRanking,
  type MatchedStakeholder,
  type MultimodalAnalysis,
  type ResearchReport,
} from '@circularos/shared';
import { NeighbourhoodMap, type MapMarkerPoint } from '../components/NeighbourhoodMap';
import { apiFetch, ApiError } from '../lib/api';

interface MediaDraft {
  id: string;
  filename: string;
  mimeType: string;
  base64Data: string;
  previewUrl?: string;
}

interface AgentRunRecord {
  id: string;
  stepName: string;
  status: string;
  outputJson: Record<string, unknown> | null;
  durationMs: number | null;
  createdAt: string;
}

interface ApprovalRecord {
  id: string;
  actionType: string;
  status: string;
  payloadJson: { label?: string };
}

interface BidRecord {
  id: string;
  bidderName: string;
  bidderType: string;
  amount: number;
  transportCost: number;
  processingCost: number;
  netRecoveryValue: number;
  status: string;
}

interface ListingRecord {
  id: string;
  title: string;
  listingType: string;
  reservePrice: number;
  status: string;
  bids: BidRecord[];
}

interface InvestigationRecord {
  id: string;
  state: string;
  confidenceScore: number | null;
  recommendedPathway: string | null;
  decisionRankingJson: DecisionRanking | null;
  visionFactsJson:
    | (Partial<MultimodalAnalysis> & {
        transcript?: string | null;
        researchReport?: ResearchReport | null;
        matchedStakeholders?: MatchedStakeholder[];
        proposedActions?: ProposedAction[];
      })
    | null;
  assumptionsJson: string[] | null;
  clarifyingQuestions: string[] | null;
  createdAt: string;
  item: {
    id: string;
    title: string;
    category: string | null;
    conditionGrade: string | null;
    quantity: number;
    mediaUrls: string[];
  };
  agentRuns?: AgentRunRecord[];
  approvals?: ApprovalRecord[];
}

const PIPELINE_AGENTS = [
  { key: 'VISION_INTAKE_AGENT', label: 'Vision Agent' },
  { key: 'SAFETY_DIAGNOSTIC_AGENT', label: 'Safety & Diagnostic' },
  { key: 'RESEARCH_MARKET_AGENT', label: 'Research & Market' },
  { key: 'CIRCULAR_DECISION_AGENT', label: 'Decision Agent' },
  { key: 'STAKEHOLDER_MATCHING_AGENT', label: 'Stakeholder Match' },
  { key: 'ACTION_ORCHESTRATION_AGENT', label: 'Action & Logistics' },
];

const STARTER_PROMPTS = [
  'Broken ceiling fan with one bent blade, motor hums but does not spin',
  'Old 12V lithium cordless drill, battery dies in 10 seconds, charger missing',
  '20kg surplus corrugated cardboard boxes in clean dry condition',
  'Wooden dining chair with a cracked back leg, otherwise solid teak',
];

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

interface ProposedAction {
  actionType: string;
  label: string;
  description: string;
}

interface NeighbourhoodPulse {
  indicators: {
    totalInvestigations: number;
    verifiedRecoveries: number;
    openCivicIssues: number;
    activeHotspots: number;
    activeBusinessDemands: number;
  };
  hotspots: Array<{
    clusterId: string;
    locationLabel: string;
    issueCount: number;
    issueTypes: string[];
  }>;
  issues: Array<{
    id: string;
    issueType: string;
    description: string;
    locationLabel: string;
    lat: number;
    lng: number;
    status: string;
  }>;
  demands: Array<{
    id: string;
    businessName: string;
    materialCategory: string;
    quantityNeededKg: number;
    maxPricePerKg: number;
    locationLabel: string;
    lat: number;
    lng: number;
  }>;
  stakeholders: Array<{
    id: string;
    orgName: string;
    stakeholderType: string;
    locationLabel: string;
    lat: number;
    lng: number;
  }>;
}

export function ChittiBotPage() {
  const [prompt, setPrompt] = useState('');
  const [media, setMedia] = useState<MediaDraft[]>([]);
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const [approvingType, setApprovingType] = useState<string | null>(null);
  const [pendingConfirmAction, setPendingConfirmAction] = useState<ProposedAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [pulseOpen, setPulseOpen] = useState(false);
  const [pulse, setPulse] = useState<NeighbourhoodPulse | null>(null);
  const [issueLoc, setIssueLoc] = useState('');
  const [issueDesc, setIssueDesc] = useState('');
  const [history, setHistory] = useState<InvestigationRecord[]>([]);
  const [active, setActive] = useState<InvestigationRecord | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [activeListing, setActiveListing] = useState<ListingRecord | null>(null);
  const [bidderName, setBidderName] = useState('');
  const [bidAmount, setBidAmount] = useState('');
  const [bidTransport] = useState('200');

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    apiFetch<{ investigations: InvestigationRecord[] }>('/investigations')
      .then((res) => setHistory(res.investigations))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!active) {
      setActiveListing(null);
      return;
    }
    apiFetch<{ listings: ListingRecord[] }>(`/marketplace/listings?investigationId=${active.id}`)
      .then((res) => setActiveListing(res.listings[0] ?? null))
      .catch(() => setActiveListing(null));
  }, [active?.id]);

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const added: MediaDraft[] = [];
    for (const file of files.slice(0, 5 - media.length)) {
      const dataUrl = await readFileAsDataUrl(file);
      added.push({
        id: crypto.randomUUID(),
        filename: file.name,
        mimeType: file.type || 'image/jpeg',
        base64Data: dataUrl,
        previewUrl: file.type.startsWith('image/') ? dataUrl : undefined,
      });
    }
    setMedia((prev) => [...prev, ...added].slice(0, 5));
    e.target.value = '';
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
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const dataUrl = await readFileAsDataUrl(blob);
        setMedia((prev) =>
          [
            ...prev,
            {
              id: crypto.randomUUID(),
              filename: `voice-${Date.now()}.webm`,
              mimeType: blob.type || 'audio/webm',
              base64Data: dataUrl,
            },
          ].slice(0, 5)
        );
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError('Microphone access denied or unavailable in this browser.');
    }
  }

  async function runInvestigation(textOverride?: string) {
    const desc = (textOverride ?? prompt).trim();
    if (!desc && media.length === 0) return;

    setError(null);
    setSending(true);
    try {
      const res = await apiFetch<{ investigation: InvestigationRecord }>('/investigations', {
        method: 'POST',
        body: JSON.stringify({
          description: desc || undefined,
          media: media.map((m) => ({
            filename: m.filename,
            mimeType: m.mimeType,
            base64Data: m.base64Data,
          })),
        }),
      });
      setActive(res.investigation);
      setHistory((prev) => [res.investigation, ...prev]);
      setPrompt('');
      setMedia([]);
      setAnswers({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Chitti could not process that request.');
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
      .map((q, idx) => ({ question: q, answer: (answers[idx] ?? '').trim() }))
      .filter((a) => a.answer.length > 0);

    if (payload.length === 0) return;
    setClarifying(true);
    setError(null);
    try {
      const res = await apiFetch<{ investigation: InvestigationRecord }>(
        `/investigations/${active.id}/clarify`,
        {
          method: 'POST',
          body: JSON.stringify({ answers: payload }),
        }
      );
      setActive(res.investigation);
      setAnswers({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Clarification failed.');
    } finally {
      setClarifying(false);
    }
  }

  async function handleApprove(action: ProposedAction) {
    if (!active) return;
    setApprovingType(action.actionType);
    setError(null);
    try {
      const res = await apiFetch<{ investigation: InvestigationRecord }>(
        `/investigations/${active.id}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({ actionType: action.actionType, label: action.label }),
        }
      );
      setActive(res.investigation);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Approval failed.');
    } finally {
      setApprovingType(null);
    }
  }

  async function loadPulse() {
    try {
      const res = await apiFetch<NeighbourhoodPulse>('/neighbourhood/pulse');
      setPulse(res);
    } catch {
      // ignore
    }
  }

  async function handleReportIssue(e: FormEvent) {
    e.preventDefault();
    if (!issueLoc.trim() || !issueDesc.trim()) return;
    try {
      await apiFetch('/neighbourhood/issues', {
        method: 'POST',
        body: JSON.stringify({
          issueType: 'DUMPING',
          locationLabel: issueLoc.trim(),
          description: issueDesc.trim(),
        }),
      });
      setIssueLoc('');
      setIssueDesc('');
      await loadPulse();
    } catch {
      // ignore
    }
  }

  async function handleResolveIssue(id: string) {
    try {
      await apiFetch(`/neighbourhood/issues/${id}/resolve`, { method: 'PATCH' });
      await loadPulse();
    } catch {
      // ignore
    }
  }

  async function openFromHistory(id: string) {
    setHistoryOpen(false);
    setError(null);
    try {
      const res = await apiFetch<{ investigation: InvestigationRecord }>(`/investigations/${id}`);
      setActive(res.investigation);
      setAnswers({});
    } catch {
      // ignore
    }
  }

  async function handleLaunchAuction(listingType: 'AUCTION' | 'RESALE' = 'AUCTION') {
    if (!active) return;
    setError(null);
    try {
      const topPathway = active.decisionRankingJson?.pathways[0];
      const resalePathway = active.decisionRankingJson?.pathways.find(
        (p) => p.pathway === 'RESELL'
      );
      const reserve =
        listingType === 'RESALE'
          ? Math.max(200, resalePathway?.estimatedGrossValue ?? 1000)
          : Math.max(0, topPathway?.netRecoveryValue ?? 500);

      const res = await apiFetch<{ listing: ListingRecord }>('/marketplace/listings', {
        method: 'POST',
        body: JSON.stringify({
          itemId: active.item.id,
          investigationId: active.id,
          listingType,
          title: active.item.title,
          description: active.visionFactsJson?.summary ?? active.item.title,
          reservePrice: reserve,
        }),
      });
      setActiveListing(res.listing);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create listing.');
    }
  }

  async function handleSubmitBid(e: FormEvent) {
    e.preventDefault();
    if (!activeListing || !bidderName.trim() || !bidAmount) return;
    setError(null);
    try {
      const res = await apiFetch<{ listing: ListingRecord }>(
        `/marketplace/listings/${activeListing.id}/bids`,
        {
          method: 'POST',
          body: JSON.stringify({
            bidderName: bidderName.trim(),
            bidderType: 'BUYER',
            amount: Number(bidAmount),
            transportCost: Number(bidTransport) || 0,
            processingCost: 0,
          }),
        }
      );
      setActiveListing(res.listing);
      setBidderName('');
      setBidAmount('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit bid.');
    }
  }

  async function handleAcceptBid(bidId: string) {
    if (!activeListing) return;
    setError(null);
    try {
      const res = await apiFetch<{ listing: ListingRecord }>(
        `/marketplace/listings/${activeListing.id}/accept-bid`,
        {
          method: 'POST',
          body: JSON.stringify({ bidId, userApproved: true }),
        }
      );
      setActiveListing(res.listing);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not accept bid.');
    }
  }

  const facts = active?.visionFactsJson;
  const hazards = (facts?.hazardFlags ?? []).filter((h) => h !== 'NONE');
  const ranking = active?.decisionRankingJson;
  const research = facts?.researchReport;
  const stakeholders = facts?.matchedStakeholders ?? [];
  const completedSteps = new Set((active?.agentRuns ?? []).map((r) => r.stepName));
  const approvedTypes = new Set((active?.approvals ?? []).map((a) => a.actionType));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Compact Bot Header + Multi-Agent Pipeline Strip */}
      <header className="sticky top-0 z-20 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur">
        <div className="w-full px-6 lg:px-10 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white">{AGENT_NAME}</span>
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  Multi-Agent Bot
                </span>
              </div>
              <p className="text-[11px] text-slate-400">CircularOS Resource Intelligence</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActive(null);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-700 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Scan</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPulseOpen(true);
                void loadPulse();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-700 transition"
            >
              <Globe className="h-3.5 w-3.5 text-emerald-400" />
              <span>Neighbourhood</span>
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(!historyOpen)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-700 transition"
            >
              <History className="h-3.5 w-3.5" />
              <span>History ({history.length})</span>
            </button>
          </div>
        </div>

        {/* Live Multi-Agent Pipeline Strip */}
        <div className="w-full px-6 lg:px-10 pb-3 flex items-center gap-2.5 overflow-x-auto">
          <Cpu className="h-3.5 w-3.5 text-slate-500 shrink-0" />
          {PIPELINE_AGENTS.map((agent) => {
            const done = completedSteps.has(agent.key);
            return (
              <span
                key={agent.key}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium border shrink-0 transition ${
                  sending
                    ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                    : done
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-800 bg-slate-900 text-slate-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    sending
                      ? 'bg-cyan-400 animate-pulse'
                      : done
                        ? 'bg-emerald-400'
                        : 'bg-slate-600'
                  }`}
                />
                {agent.label}
              </span>
            );
          })}
        </div>
      </header>

      {/* Slide-over Neighbourhood Intelligence Drawer */}
      {pulseOpen && (
        <div className="fixed inset-0 z-30 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setPulseOpen(false)} />
          <div className="relative z-10 w-full max-w-md bg-slate-900 border-l border-slate-800 p-5 flex flex-col gap-4 overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-white">Neighbourhood Intelligence</span>
              </div>
              <button
                type="button"
                onClick={() => setPulseOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pulse && (
              <>
                <NeighbourhoodMap
                  heightClass="h-56"
                  markers={[
                    ...pulse.stakeholders.map(
                      (s): MapMarkerPoint => ({
                        id: `s-${s.id}`,
                        lat: s.lat,
                        lng: s.lng,
                        title: s.orgName,
                        subtitle: `${s.stakeholderType} • ${s.locationLabel}`,
                        kind: 'stakeholder',
                      })
                    ),
                    ...pulse.issues
                      .filter((i) => i.status !== 'RESOLVED')
                      .map(
                        (i): MapMarkerPoint => ({
                          id: `i-${i.id}`,
                          lat: i.lat,
                          lng: i.lng,
                          title: `${i.issueType} Hotspot`,
                          subtitle: `${i.locationLabel}: ${i.description}`,
                          kind: 'issue',
                        })
                      ),
                    ...pulse.demands.map(
                      (d): MapMarkerPoint => ({
                        id: `d-${d.id}`,
                        lat: d.lat,
                        lng: d.lng,
                        title: d.businessName,
                        subtitle: `Needs ${d.quantityNeededKg}kg ${d.materialCategory}`,
                        kind: 'demand',
                      })
                    ),
                  ]}
                />

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                    <div className="text-base font-bold text-emerald-400">
                      {pulse.indicators.verifiedRecoveries}
                    </div>
                    <div className="text-[10px] text-slate-400">Verified</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                    <div className="text-base font-bold text-amber-400">
                      {pulse.indicators.activeHotspots}
                    </div>
                    <div className="text-[10px] text-slate-400">Hotspots</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                    <div className="text-base font-bold text-cyan-400">
                      {pulse.indicators.activeBusinessDemands}
                    </div>
                    <div className="text-[10px] text-slate-400">Buyer Needs</div>
                  </div>
                </div>

                {/* Local Business Material Demand */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Local Business Demand
                  </div>
                  {pulse.demands.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs space-y-0.5"
                    >
                      <div className="font-semibold text-white">{d.businessName}</div>
                      <div className="text-emerald-300">
                        Needs {d.quantityNeededKg}kg {d.materialCategory}
                      </div>
                      <div className="text-slate-400">{d.locationLabel}</div>
                    </div>
                  ))}
                </div>

                {/* Civic Hotspots & Issue Reporting */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    Waste Hotspots &amp; Civic Issues
                  </div>
                  <form onSubmit={handleReportIssue} className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <input
                      type="text"
                      required
                      value={issueLoc}
                      onChange={(e) => setIssueLoc(e.target.value)}
                      placeholder="Location (e.g. Madhapur Main Rd)"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="text"
                      required
                      value={issueDesc}
                      onChange={(e) => setIssueDesc(e.target.value)}
                      placeholder="Describe illegal dumping or hazard..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      Report Neighbourhood Issue
                    </button>
                  </form>

                  {pulse.issues.map((issue) => (
                    <div
                      key={issue.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs flex items-start justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-white">
                          {issue.issueType} • {issue.locationLabel}
                        </div>
                        <p className="text-slate-400 mt-0.5">{issue.description}</p>
                      </div>
                      {issue.status !== 'RESOLVED' ? (
                        <button
                          type="button"
                          onClick={() => handleResolveIssue(issue.id)}
                          className="rounded bg-slate-800 px-2 py-1 text-[10px] text-emerald-300 hover:bg-slate-700 shrink-0"
                        >
                          Resolve
                        </button>
                      ) : (
                        <span className="text-[10px] text-emerald-400 shrink-0">RESOLVED</span>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Slide-over History Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-30 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setHistoryOpen(false)} />
          <div className="relative z-10 w-80 bg-slate-900 border-l border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <span className="text-sm font-semibold text-white">Recent Investigations</span>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 overflow-y-auto flex-1">
              {history.length === 0 ? (
                <p className="text-xs text-slate-500">No scans yet.</p>
              ) : (
                history.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => openFromHistory(inv.id)}
                    className="w-full text-left rounded-xl border border-slate-800 bg-slate-950/60 p-3 hover:border-emerald-500/40 transition"
                  >
                    <div className="text-sm font-medium text-white truncate">{inv.item.title}</div>
                    <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
                      <span>{inv.recommendedPathway ?? inv.state}</span>
                      <span>{Math.round((inv.confidenceScore ?? 0) * 100)}%</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Bot Stream */}
      <main className="flex-1 w-full px-6 lg:px-10 py-6 space-y-6">
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {!active && !sending && (
          <div className="py-10 text-center space-y-6">
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <Sparkles className="h-7 w-7" />
            </div>
            <div className="space-y-3 max-w-3xl mx-auto">
              <h1 className="text-3xl font-bold text-white">Hi, I&apos;m {AGENT_NAME}</h1>
              <p className="text-base text-slate-200">
                Drop a photo, record a voice note, or describe an unwanted or damaged item. My
                specialized agents will inspect it, check hazards, rank circular pathways, and
                prepare next steps.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-5xl mx-auto text-left">
              {STARTER_PROMPTS.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => void runInvestigation(example)}
                  className="rounded-xl border border-slate-700 bg-slate-900/85 px-5 py-4 text-sm text-slate-100 hover:border-emerald-500/60 hover:text-white transition"
                >
                  &ldquo;{example}&rdquo;
                </button>
              ))}
            </div>
          </div>
        )}

        {sending && (
          <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-6 flex items-center gap-3 text-sm text-cyan-200">
            <Loader2 className="h-5 w-5 animate-spin text-cyan-400 shrink-0" />
            <span>
              {AGENT_NAME}&apos;s multi-agent pipeline is analyzing vision, safety hazards, and
              circular pathways...
            </span>
          </div>
        )}

        {active && !sending && (
          <div className="space-y-4">
            {/* Bot Summary Card */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="h-8 w-8 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-white">{active.item.title}</h2>
                    <p className="text-sm text-slate-300 mt-0.5">{facts?.summary}</p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-block rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                    {facts?.conditionGrade ?? active.item.conditionGrade}
                  </span>
                  <div className="text-xs text-slate-400 mt-1">
                    {Math.round((active.confidenceScore ?? 0) * 100)}% confidence
                  </div>
                </div>
              </div>

              {facts?.transcript && (
                <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-3.5 py-2.5 text-xs text-cyan-200">
                  <span className="font-semibold">Voice Transcript:</span> &ldquo;{facts.transcript}&rdquo;
                </div>
              )}

              {hazards.length > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex gap-3 text-sm text-amber-200">
                  <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-xs uppercase tracking-wide">
                      Safety &amp; Diagnostic Agent Alert: {hazards.join(', ')}
                    </div>
                    <p className="text-xs mt-1 text-amber-100/90">
                      {facts?.safetyNotice ||
                        'Handle carefully and route through an authorised facility.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Detected Objects */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(facts?.objects ?? []).map((obj, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <div className="flex justify-between text-sm font-medium text-white">
                      <span>{obj.name}</span>
                      <span className="text-xs text-slate-400">Qty {obj.estimatedQuantity}</span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      Materials: {obj.materials.join(', ')}
                    </div>
                    {obj.visibleDamage.length > 0 && (
                      <div className="text-xs text-amber-300 mt-1">
                        Visible wear: {obj.visibleDamage.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Facts vs Assumptions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400 mb-2">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Detected Facts</span>
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                    {(facts?.detectedFacts ?? []).map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-400 mb-2">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Assumptions &amp; Estimates</span>
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                    {(active.assumptionsJson ?? []).length === 0 ? (
                      <li className="text-slate-500">None recorded.</li>
                    ) : (
                      (active.assumptionsJson ?? []).map((a, i) => <li key={i}>{a}</li>)
                    )}
                  </ul>
                </div>
              </div>
            </div>

            {/* Follow-up Questions right after Product Details (max 4, Yes/No) */}
            {(active.clarifyingQuestions ?? []).length > 0 && (
              <form
                onSubmit={handleClarify}
                className="rounded-2xl border border-cyan-500/40 bg-slate-900/90 p-5 space-y-3.5"
              >
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Step 2: Quick Follow-Up Questions from {AGENT_NAME} (Yes / No)
                  </div>
                  <p className="text-xs text-slate-300 mt-1">
                    Answer these quick questions so {AGENT_NAME} can give you accurate Repair vs.
                    Replace costs, pathway rankings, and nearby services.
                  </p>
                </div>
                {(active.clarifyingQuestions ?? []).slice(0, 4).map((q, idx) => {
                  const selected = answers[idx];
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                    >
                      <span className="text-xs text-slate-100">{q}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {(['Yes', 'No'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setAnswers((prev) => ({ ...prev, [idx]: opt }))}
                            className={`rounded-lg px-4 py-1.5 text-xs font-semibold border transition ${
                              selected === opt
                                ? opt === 'Yes'
                                  ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                                  : 'border-rose-400 bg-rose-500 text-white'
                                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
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
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition"
                >
                  {clarifying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {clarifying
                      ? `${AGENT_NAME} is calculating refined recommendations...`
                      : 'Submit & Get Refined Answers'}
                  </span>
                </button>
              </form>
            )}

            {/* Refined Research: Repair Cost vs Replace Cost + Chitti's Suggestion */}
            {research && (() => {
              const repairTotal =
                research.repairDiagnostics.estimatedPartsCostUsd +
                research.repairDiagnostics.estimatedLabourCostUsd;
              const replaceBenchmark = ranking?.estimatedReplacementCost ?? 0;
              const cond = facts?.conditionGrade ?? active.item.conditionGrade;
              const criticalHazard =
                hazards.includes('LITHIUM_BATTERY') ||
                hazards.includes('CHEMICAL') ||
                hazards.includes('PRESSURIZED');
              const isWasteToRepair =
                criticalHazard ||
                cond === 'SEVERELY_DAMAGED' ||
                (replaceBenchmark > 0 && repairTotal >= replaceBenchmark * 0.65);

              let verdictTitle = 'I suggest repairing it';
              let verdictReason = `Repairing (~₹${repairTotal.toLocaleString('en-IN')}) is significantly cheaper than replacing (~₹${replaceBenchmark.toLocaleString('en-IN')}) and extends the item's useful life.`;
              let verdictStyle = 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200';

              if (cond === 'EXCELLENT' || cond === 'GOOD') {
                verdictTitle = 'No repair needed — reuse or resell it';
                verdictReason =
                  'The item appears to be in good working condition, so spending on repairs is unnecessary.';
              } else if (isWasteToRepair) {
                verdictTitle = 'I suggest replacing it — repair is a waste of money';
                verdictStyle = 'border-amber-500/40 bg-amber-500/10 text-amber-200';
                if (criticalHazard) {
                  verdictReason = `Hazardous components (${hazards.join(', ')}) make repair unsafe and uneconomical compared to safe disposal and replacement.`;
                } else if (cond === 'SEVERELY_DAMAGED') {
                  verdictReason = `Severe damage means repair (~₹${repairTotal.toLocaleString('en-IN')}) is unreliable and not worth the cost compared to a replacement (${research.marketIntelligence.replacementCostRangeUsd}).`;
                } else {
                  verdictReason = `Estimated repair (~₹${repairTotal.toLocaleString('en-IN')}) costs too close to a new replacement (${research.marketIntelligence.replacementCostRangeUsd}), so replacing it makes better financial sense.`;
                }
              }

              return (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wrench className="h-4 w-4 text-cyan-400" />
                      <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                        Repair vs. Replace Cost Research
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {research.groundingUsed ? 'Live Web Grounded' : 'AI Estimate'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300">{research.productSpecsSummary}</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] uppercase tracking-wider text-slate-400">
                          Estimated Repair Cost
                        </span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                          Complexity: {research.repairDiagnostics.repairComplexity}
                        </span>
                      </div>
                      <div className="text-xl font-bold text-white">
                        ₹{repairTotal.toLocaleString('en-IN')}
                      </div>
                      <div className="text-xs text-slate-300">
                        Parts ~₹{research.repairDiagnostics.estimatedPartsCostUsd.toLocaleString('en-IN')} + Labour ~₹
                        {research.repairDiagnostics.estimatedLabourCostUsd.toLocaleString('en-IN')}
                      </div>
                      {research.repairDiagnostics.possibleFaults.length > 0 && (
                        <div className="text-xs text-slate-400">
                          <span className="text-slate-300 font-medium">Likely issues:</span>{' '}
                          {research.repairDiagnostics.possibleFaults.join(', ')}
                        </div>
                      )}
                      <p className="text-[11px] text-amber-300/90">
                        {research.repairDiagnostics.safetyPrecautions}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] uppercase tracking-wider text-slate-400">
                          Estimated Replace &amp; Resale Value
                        </span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                          Demand: {research.marketIntelligence.demandLevel}
                        </span>
                      </div>
                      <div className="text-xl font-bold text-white">
                        {research.marketIntelligence.replacementCostRangeUsd}
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs pt-0.5">
                        <div>
                          <div className="text-[10px] text-slate-400">Second-Hand Resale</div>
                          <div className="font-semibold text-emerald-300">
                            {research.marketIntelligence.secondHandValueRangeUsd}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400">Recoverable Scrap</div>
                          <div className="font-medium text-slate-200">
                            {research.marketIntelligence.recoverableMaterialValueUsd}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400">Est. Transport</div>
                          <div className="font-medium text-slate-200">
                            ₹{research.marketIntelligence.estimatedTransportCostUsd.toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {research.marketIntelligence.marketNotes}
                      </p>
                    </div>
                  </div>

                  <div className={`rounded-xl border p-3.5 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${verdictStyle}`}>
                    <div>
                      <div className="font-semibold text-sm">{verdictTitle}</div>
                      <p className="mt-1 opacity-90">{verdictReason}</p>
                    </div>
                    {!activeListing ? (
                      <button
                        type="button"
                        onClick={() => void handleLaunchAuction('RESALE')}
                        className="shrink-0 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
                      >
                        Sell Second-Hand ({research.marketIntelligence.secondHandValueRangeUsd})
                      </button>
                    ) : (
                      <span className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300">
                        Listed ({activeListing.listingType})
                      </span>
                    )}
                  </div>

                  {research.citations.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {research.citations.map((c, idx) => (
                        <a
                          key={idx}
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-cyan-300 hover:border-cyan-500/40 transition"
                        >
                          <span className="truncate max-w-[200px]">{c.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Circular Decision Agent Ranking */}
            {ranking && (
              <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                      Circular Decision Agent Recommendation
                    </div>
                    <h3 className="text-base font-bold text-white mt-0.5">
                      Best Pathway: {ranking.recommendedPathway.replaceAll('_', ' ')}
                    </h3>
                  </div>
                  <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300">
                    Est. New Replacement: ₹{ranking.estimatedReplacementCost.toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-xs text-slate-300">{ranking.explanation}</p>

                <div className="space-y-2 pt-1">
                  {ranking.pathways.slice(0, 5).map((p, idx) => (
                    <div
                      key={p.pathway}
                      className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                        idx === 0
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : 'border-slate-800 bg-slate-950/50'
                      }`}
                    >
                      <div>
                        <span className="font-semibold text-white">
                          #{idx + 1} {p.label}
                        </span>
                        <p className="text-slate-400 mt-0.5">{p.rationale}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold text-emerald-300">Score {p.score}/100</div>
                        <div className="text-slate-400">
                          Net ₹{p.netRecoveryValue.toLocaleString('en-IN')} • {p.co2AvoidedKg}kg CO₂e
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">{ranking.uncertaintyNote}</p>

                {/* 2-Line Environmental Impact (Red or Green) */}
                {(() => {
                  const isRed =
                    hazards.length > 0 ||
                    (facts?.conditionGrade ?? active.item.conditionGrade) === 'SEVERELY_DAMAGED';
                  const topCo2 = ranking.pathways[0]?.co2AvoidedKg ?? 4.5;
                  return (
                    <div
                      className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                        isRed
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      }`}
                    >
                      <div className="font-semibold">
                        {isRed
                          ? `Environmental Risk: Contains ${hazards.length > 0 ? hazards.join(', ') : 'severely damaged material'} — improper disposal risks pollution or fire.`
                          : `Environmental Impact: Choosing ${ranking.recommendedPathway.replaceAll('_', ' ')} avoids ~${topCo2} kg CO₂e and landfill waste.`}
                      </div>
                      <div className="opacity-90 mt-0.5">
                        {isRed
                          ? 'Route only through an authorised recycler or hazardous facility to prevent soil and water contamination.'
                          : 'Keeping this resource in circulation reduces raw material extraction and manufacturing emissions.'}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Matched Local Stakeholders + Always-Visible Map & Auction */}
            {stakeholders.length > 0 && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-emerald-400" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                      Matched Local Stakeholders &amp; Map
                    </span>
                  </div>
                  {!activeListing && (
                    <button
                      type="button"
                      onClick={() => void handleLaunchAuction('AUCTION')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition"
                    >
                      <Gavel className="h-3.5 w-3.5" />
                      <span>Open Auction / Request Quotes</span>
                    </button>
                  )}
                </div>

                <NeighbourhoodMap
                  heightClass="h-56"
                  markers={stakeholders
                    .filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number')
                    .map(
                      (s): MapMarkerPoint => ({
                        id: s.id,
                        lat: s.lat,
                        lng: s.lng,
                        title: s.orgName,
                        subtitle: `${s.stakeholderType} • ${s.distanceKm}km away`,
                        kind: 'stakeholder',
                      })
                    )}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {stakeholders.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">{s.orgName}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-emerald-300 shrink-0">
                          {s.matchScore}% match
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {s.stakeholderType} • {s.locationLabel} ({s.distanceKm} km)
                      </div>
                      <div className="text-[11px] text-slate-300">
                        {s.matchReasons.slice(0, 2).join(' • ')}
                      </div>
                    </div>
                  ))}
                </div>

                {activeListing && (
                  <div className="rounded-xl border border-emerald-500/30 bg-slate-950/70 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-white">
                          {activeListing.listingType}: {activeListing.title}
                        </span>
                        <div className="text-[11px] text-slate-400">
                          Suggested Reserve: ₹{activeListing.reservePrice.toLocaleString('en-IN')} • Status:{' '}
                          {activeListing.status}
                        </div>
                      </div>
                    </div>

                    {activeListing.bids.length > 0 && (
                      <div className="space-y-2">
                        {activeListing.bids.map((b, i) => (
                          <div
                            key={b.id}
                            className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                              b.status === 'ACCEPTED'
                                ? 'border-emerald-500/50 bg-emerald-500/10'
                                : 'border-slate-800 bg-slate-900/70'
                            }`}
                          >
                            <div>
                              <span className="font-semibold text-white">
                                #{i + 1} {b.bidderName}
                              </span>
                              <div className="text-[11px] text-slate-400">
                                Offer ₹{b.amount.toLocaleString('en-IN')} − Transport ₹
                                {b.transportCost.toLocaleString('en-IN')} ={' '}
                                <span className="text-emerald-300 font-medium">
                                  Net ₹{b.netRecoveryValue.toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>
                            {activeListing.status === 'ACTIVE' ? (
                              <button
                                type="button"
                                onClick={() => handleAcceptBid(b.id)}
                                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                              >
                                Approve &amp; Accept
                              </button>
                            ) : (
                              <span className="text-[11px] font-medium text-emerald-300">
                                {b.status}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {activeListing.status === 'ACTIVE' && (
                      <form onSubmit={handleSubmitBid} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                        <input
                          type="text"
                          required
                          placeholder="Buyer / Recycler name"
                          value={bidderName}
                          onChange={(e) => setBidderName(e.target.value)}
                          className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                        />
                        <input
                          type="number"
                          required
                          min={0}
                          placeholder="Offer (₹)"
                          value={bidAmount}
                          onChange={(e) => setBidAmount(e.target.value)}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                        >
                          Add Bid
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Action & Logistics Agent (Approval-gated, mutually exclusive) */}
            {(facts?.proposedActions ?? []).length > 0 && (() => {
              const hasAnyApproval = approvedTypes.size > 0;
              return (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Proposed Actions (Choose One — Requires Your Approval)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(facts?.proposedActions ?? []).map((action) => {
                      const approved = approvedTypes.has(action.actionType);
                      const disabledByOther = !approved && hasAnyApproval;
                      return (
                        <div
                          key={action.actionType}
                          className={`rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 flex flex-col justify-between gap-3 ${
                            disabledByOther ? 'opacity-50' : ''
                          }`}
                        >
                          <div>
                            <div className="text-sm font-medium text-white">{action.label}</div>
                            <p className="text-xs text-slate-400 mt-1">{action.description}</p>
                          </div>
                          <button
                            type="button"
                            disabled={approved || disabledByOther || approvingType === action.actionType}
                            onClick={() => setPendingConfirmAction(action)}
                            className={`w-full rounded-lg px-3 py-2 text-xs font-semibold transition ${
                              approved
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 cursor-default'
                                : disabledByOther
                                  ? 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            }`}
                          >
                            {approved
                              ? 'Approved & Queued'
                              : disabledByOther
                                ? 'Disabled (Another Action Approved)'
                                : approvingType === action.actionType
                                  ? 'Recording approval...'
                                  : 'Approve Action'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </main>

      {/* Approval Disclaimer Confirmation Modal */}
      {pendingConfirmAction && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setPendingConfirmAction(null)}
          />
          <div className="relative z-10 w-full max-w-lg rounded-2xl border border-amber-500/40 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-6 w-6 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-white">
                  Confirm Action: {pendingConfirmAction.label}
                </h3>
                <p className="text-xs text-slate-300 mt-1">{pendingConfirmAction.description}</p>
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200 leading-relaxed">
              <span className="font-semibold">Disclaimer:</span> Estimates are based on visible
              inspection and market benchmarks; final quotes may vary after physical verification.
              Once you approve this action, the other proposed options for this item will be
              disabled. Do you want to go ahead?
            </div>

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setPendingConfirmAction(null)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingConfirmAction;
                  setPendingConfirmAction(null);
                  void handleApprove(action);
                }}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
              >
                Yes, Approve &amp; Proceed
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Bottom Bot Composer */}
      <footer className="sticky bottom-0 z-20 border-t border-slate-800 bg-slate-950/95 backdrop-blur">
        <form onSubmit={handleSubmit} className="w-full px-6 lg:px-10 py-3.5 space-y-2">
          {media.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {media.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg border border-slate-700 bg-slate-900 p-1 flex items-center gap-1.5"
                >
                  {m.previewUrl ? (
                    <img src={m.previewUrl} alt={m.filename} className="h-9 w-9 rounded object-cover" />
                  ) : (
                    <span className="text-[11px] text-cyan-300 px-2">{m.filename}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setMedia((prev) => prev.filter((x) => x.id !== m.id))}
                    className="p-1 text-slate-400 hover:text-red-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <label
              title="Attach photo or video"
              className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-400 transition"
            >
              <Camera className="h-5 w-5" />
              <input
                type="file"
                accept="image/*,audio/*,video/*"
                multiple
                onChange={handleFileSelect}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={toggleRecording}
              title={recording ? 'Stop voice recording' : 'Record voice'}
              className={`rounded-xl border p-2.5 transition ${
                recording
                  ? 'border-red-500/50 bg-red-500/15 text-red-400'
                  : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-400'
              }`}
            >
              {recording ? <Square className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={`Message ${AGENT_NAME} — describe an item, attach a photo, or record voice...`}
              className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />

            <button
              type="submit"
              disabled={sending || (!prompt.trim() && media.length === 0)}
              className="rounded-xl bg-emerald-500 p-2.5 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
              aria-label="Send to Chitti"
            >
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            </button>
          </div>
        </form>
      </footer>
    </div>
  );
}
