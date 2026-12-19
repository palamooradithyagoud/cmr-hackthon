import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  Camera,
  CheckCircle2,
  Clock,
  FileCheck2,
  HelpCircle,
  Loader2,
  Mic,
  Square,
  Trash2,
} from 'lucide-react';
import { AGENT_NAME, type MultimodalAnalysis } from '@circularos/shared';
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

interface InvestigationRecord {
  id: string;
  state: string;
  confidenceScore: number | null;
  visionFactsJson: (Partial<MultimodalAnalysis> & { transcript?: string | null }) | null;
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
}

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export function InvestigatePage() {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [media, setMedia] = useState<MediaDraft[]>([]);
  const [recording, setRecording] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<InvestigationRecord[]>([]);
  const [active, setActive] = useState<InvestigationRecord | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    apiFetch<{ investigations: InvestigationRecord[] }>('/investigations')
      .then((res) => {
        setHistory(res.investigations);
        if (res.investigations.length > 0 && !active) {
          return apiFetch<{ investigation: InvestigationRecord }>(
            `/investigations/${res.investigations[0].id}`
          ).then((detail) => setActive(detail.investigation));
        }
      })
      .catch(() => {});
  }, []);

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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ investigation: InvestigationRecord }>('/investigations', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim() || undefined,
          description: description.trim() || undefined,
          quantity,
          media: media.map((m) => ({
            filename: m.filename,
            mimeType: m.mimeType,
            base64Data: m.base64Data,
          })),
        }),
      });
      setActive(res.investigation);
      setHistory((prev) => [res.investigation, ...prev]);
      setTitle('');
      setDescription('');
      setQuantity(1);
      setMedia([]);
      setAnswers({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Investigation failed');
    } finally {
      setSubmitting(false);
    }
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
      setError(err instanceof ApiError ? err.message : 'Clarification failed');
    } finally {
      setClarifying(false);
    }
  }

  async function selectHistory(id: string) {
    try {
      const res = await apiFetch<{ investigation: InvestigationRecord }>(`/investigations/${id}`);
      setActive(res.investigation);
      setAnswers({});
    } catch {
      // ignore
    }
  }

  const facts = active?.visionFactsJson;
  const hazards = (facts?.hazardFlags ?? []).filter((h) => h !== 'NONE');

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left Column: Multimodal Intake + Recent History */}
      <div className="xl:col-span-5 space-y-6">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white">New {AGENT_NAME} Scan</h1>
              <p className="text-xs text-slate-400">Upload a photo, record voice, or describe an item</p>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="cursor-pointer flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 px-3 py-3 text-xs font-medium text-slate-200 hover:border-emerald-500/50 transition">
              <Camera className="h-4 w-4 text-emerald-400" />
              <span>Add Photo / Media</span>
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
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-medium transition ${
                recording
                  ? 'border-red-500/50 bg-red-500/15 text-red-300'
                  : 'border-slate-700 bg-slate-950/60 text-slate-200 hover:border-cyan-500/50'
              }`}
            >
              {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4 text-cyan-400" />}
              <span>{recording ? 'Stop Recording' : 'Record Voice'}</span>
            </button>
          </div>

          {media.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {media.map((m) => (
                <div
                  key={m.id}
                  className="relative rounded-lg border border-slate-700 bg-slate-950 p-1.5 flex items-center gap-2"
                >
                  {m.previewUrl ? (
                    <img src={m.previewUrl} alt={m.filename} className="h-12 w-12 rounded object-cover" />
                  ) : (
                    <div className="h-12 px-2 flex items-center text-[11px] text-cyan-300">
                      {m.filename}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setMedia((prev) => prev.filter((x) => x.id !== m.id))}
                    className="rounded p-1 text-slate-400 hover:text-red-400"
                    aria-label="Remove media"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">Item Name (Optional)</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Broken ceiling fan"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Qty</label>
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Description / Symptoms
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what happened, age, visible damage, or what you want to do with it..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? `${AGENT_NAME} is inspecting...` : `Analyze with ${AGENT_NAME}`}</span>
          </button>
        </form>

        {history.length > 0 && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
              Recent Investigations
            </h2>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {history.map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => selectHistory(inv.id)}
                  className={`w-full text-left rounded-xl px-3 py-2.5 text-sm border transition ${
                    active?.id === inv.id
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-white'
                      : 'border-slate-800 bg-slate-950/40 text-slate-300 hover:bg-slate-800/50'
                  }`}
                >
                  <div className="font-medium truncate">{inv.item.title}</div>
                  <div className="text-[11px] text-slate-400 flex items-center justify-between mt-0.5">
                    <span>{inv.item.conditionGrade ?? inv.state}</span>
                    <span>{Math.round((inv.confidenceScore ?? 0) * 100)}% conf.</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right Column: Structured Investigation Workspace */}
      <div className="xl:col-span-7 space-y-5">
        {!active ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center text-slate-400">
            <Bot className="h-10 w-10 text-emerald-400/70 mx-auto mb-3" />
            <p className="text-sm">
              Upload a photo, record a voice note, or describe an item on the left to start a structured{' '}
              {AGENT_NAME} investigation.
            </p>
          </div>
        ) : (
          <>
            {/* Summary & Condition */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="inline-block rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 mb-2">
                    State: {active.state}
                  </span>
                  <h2 className="text-xl font-bold text-white">{active.item.title}</h2>
                  <p className="text-sm text-slate-300 mt-1">{facts?.summary}</p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">Condition</div>
                  <div className="text-sm font-semibold text-white">
                    {facts?.conditionGrade ?? active.item.conditionGrade}
                  </div>
                  <div className="text-xs text-emerald-400 mt-0.5">
                    {Math.round((active.confidenceScore ?? 0) * 100)}% confidence
                  </div>
                </div>
              </div>

              {facts?.transcript && (
                <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3 text-xs text-cyan-200">
                  <span className="font-semibold">Voice Transcript:</span> &ldquo;{facts.transcript}&rdquo;
                </div>
              )}

              {hazards.length > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex gap-3 text-sm text-amber-200">
                  <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Safety &amp; Hazard Notice ({hazards.join(', ')})</div>
                    <p className="text-xs mt-1 text-amber-100/90">
                      {facts?.safetyNotice || 'Handle with appropriate protective care and use authorised facilities.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Detected Objects */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Identified Objects &amp; Materials
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(facts?.objects ?? []).map((obj, i) => (
                    <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-sm text-white">{obj.name}</span>
                        <span className="text-[11px] text-slate-400">Qty: {obj.estimatedQuantity}</span>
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
              </div>
            </div>

            {/* Facts vs Assumptions */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-3">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Detected Facts</span>
                </div>
                <ul className="space-y-1.5 text-sm text-slate-300 list-disc pl-4">
                  {(facts?.detectedFacts ?? []).map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400 mb-3">
                  <FileCheck2 className="h-4 w-4" />
                  <span>Assumptions &amp; Estimates</span>
                </div>
                <ul className="space-y-1.5 text-sm text-slate-300 list-disc pl-4">
                  {(active.assumptionsJson ?? []).length === 0 ? (
                    <li className="text-slate-500">No unverified assumptions recorded.</li>
                  ) : (
                    (active.assumptionsJson ?? []).map((a, i) => <li key={i}>{a}</li>)
                  )}
                </ul>
              </div>
            </div>

            {/* Clarifying Questions */}
            {(active.clarifyingQuestions ?? []).length > 0 && (
              <form
                onSubmit={handleClarify}
                className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 space-y-4"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <HelpCircle className="h-4 w-4" />
                  <span>{AGENT_NAME} needs a few details to improve accuracy</span>
                </div>
                {(active.clarifyingQuestions ?? []).map((q, idx) => (
                  <div key={idx}>
                    <label className="block text-xs font-medium text-slate-200 mb-1">{q}</label>
                    <input
                      type="text"
                      value={answers[idx] ?? ''}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [idx]: e.target.value }))}
                      placeholder="Your answer..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                ))}
                <button
                  type="submit"
                  disabled={clarifying}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition"
                >
                  {clarifying && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Submit Answers to {AGENT_NAME}</span>
                </button>
              </form>
            )}

            {/* Agent Run Audit Log */}
            {(active.agentRuns ?? []).length > 0 && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  <Clock className="h-4 w-4" />
                  <span>Investigation Audit Log</span>
                </div>
                <div className="space-y-2">
                  {(active.agentRuns ?? []).map((run) => (
                    <div
                      key={run.id}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-slate-200">{run.stepName}</span>
                      <span className="text-slate-400">
                        {String((run.outputJson as { provider?: string } | null)?.provider ?? 'system')} •{' '}
                        {run.durationMs ?? 0}ms • {run.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
