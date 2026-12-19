import {
  MultimodalAnalysisSchema,
  type MultimodalAnalysis,
  type ClarifyAnswersInput,
} from '@circularos/shared';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

const SYSTEM_PROMPT = `You are Chitti, the CircularOS Multimodal Resource Intelligence Agent.
Analyze the provided image(s), voice transcript, and/or text description of physical item(s) or materials.

MANDATORY SAFETY & TRUST RULES:
1. NEVER claim that a photograph proves hidden internal damage (e.g. internal motor burnout, hidden PCB corrosion, internal battery cell state). Put unverified internal possibilities under "assumptionsAndEstimates".
2. Clearly separate "detectedFacts" (directly visible or explicitly stated by the user) from "assumptionsAndEstimates" (inferred materials, weight, internal state, or estimates).
3. Detect multiple objects if present in the scene.
4. Flag any hazards from: NONE, LITHIUM_BATTERY, ELECTRICAL, CHEMICAL, SHARP_GLASS_OR_METAL, PRESSURIZED, E_WASTE. If any hazard other than NONE is present, provide a clear "safetyNotice" advising appropriate caution.
5. Ask 1 to 4 concise "clarifyingQuestions" if information needed for repair/resale/recycling is missing (e.g. does it power on, approximate dimensions/weight, missing parts).

Return ONLY valid JSON matching this exact structure:
{
  "summary": "string",
  "objects": [
    {
      "name": "string",
      "category": "string",
      "estimatedQuantity": 1,
      "materials": ["string"],
      "visibleDamage": ["string"],
      "confidence": 0.85
    }
  ],
  "primaryMaterials": ["string"],
  "conditionGrade": "EXCELLENT" | "GOOD" | "FAIR" | "DAMAGED_REPAIRABLE" | "SEVERELY_DAMAGED" | "UNKNOWN",
  "conditionRationale": "string",
  "detectedFacts": ["string"],
  "assumptionsAndEstimates": ["string"],
  "hazardFlags": ["NONE" | "LITHIUM_BATTERY" | "ELECTRICAL" | "CHEMICAL" | "SHARP_GLASS_OR_METAL" | "PRESSURIZED" | "E_WASTE"],
  "safetyNotice": "string or null",
  "clarifyingQuestions": ["string"],
  "overallConfidence": 0.8
}`;

export interface MultimodalInput {
  title?: string;
  description?: string;
  transcript?: string;
  images: Array<{ mimeType: string; base64: string }>;
  previousAnalysis?: MultimodalAnalysis;
  clarifications?: ClarifyAnswersInput['answers'];
}

export interface MultimodalResult {
  analysis: MultimodalAnalysis;
  provider: 'groq' | 'gemini' | 'nvidia';
  durationMs: number;
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Response did not contain a JSON object');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

function normalizeAndParseAnalysis(rawText: string): MultimodalAnalysis {
  const raw = extractJsonObject(rawText) as Record<string, unknown>;

  const clampConf = (val: unknown, fallback = 0.75): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    if (n > 1 && n <= 100) return Number((n / 100).toFixed(2));
    return Math.max(0, Math.min(1, n));
  };

  if (Array.isArray(raw.objects)) {
    raw.objects = raw.objects.map((obj) => {
      const o = (obj ?? {}) as Record<string, unknown>;
      return {
        ...o,
        estimatedQuantity: Math.max(1, Math.round(Number(o.estimatedQuantity) || 1)),
        materials: Array.isArray(o.materials) && o.materials.length > 0 ? o.materials : ['Unknown'],
        visibleDamage: Array.isArray(o.visibleDamage) ? o.visibleDamage : [],
        confidence: clampConf(o.confidence, 0.75),
      };
    });
  }

  if (!Array.isArray(raw.primaryMaterials) || raw.primaryMaterials.length === 0) {
    raw.primaryMaterials = ['Unknown'];
  }
  if (!Array.isArray(raw.detectedFacts) || raw.detectedFacts.length === 0) {
    raw.detectedFacts = [String(raw.summary ?? 'Submitted for circular assessment')];
  }
  if (!Array.isArray(raw.assumptionsAndEstimates)) {
    raw.assumptionsAndEstimates = [];
  }
  if (!Array.isArray(raw.hazardFlags) || raw.hazardFlags.length === 0) {
    raw.hazardFlags = ['NONE'];
  }
  if (raw.safetyNotice === '') {
    raw.safetyNotice = null;
  }
  if (Array.isArray(raw.clarifyingQuestions)) {
    raw.clarifyingQuestions = raw.clarifyingQuestions.slice(0, 5);
  }
  raw.overallConfidence = clampConf(raw.overallConfidence, 0.75);

  return MultimodalAnalysisSchema.parse(raw);
}

function buildUserPrompt(input: MultimodalInput): string {
  const parts: string[] = [];
  if (input.title) parts.push(`Item title: ${input.title}`);
  if (input.description) parts.push(`User description: ${input.description}`);
  if (input.transcript) parts.push(`Voice transcript: ${input.transcript}`);
  if (input.images.length > 0) {
    parts.push(`Attached images: ${input.images.length} image(s) provided for visual inspection.`);
  }
  if (input.previousAnalysis && input.clarifications?.length) {
    parts.push(`Previous analysis JSON:\n${JSON.stringify(input.previousAnalysis)}`);
    parts.push(
      `User answers to clarifying questions:\n${input.clarifications
        .map((c) => `- Q: ${c.question}\n  A: ${c.answer}`)
        .join('\n')}`
    );
    parts.push('Update the analysis incorporating these user-confirmed facts and adjust confidence accordingly.');
  }
  if (parts.length === 0) {
    throw new AppError(400, 'Provide at least an image, voice recording, or text description.');
  }
  return parts.join('\n\n');
}

export async function transcribeAudio(input: {
  base64: string;
  mimeType: string;
}): Promise<{ transcript: string; provider: 'groq' | 'gemini' }> {
  const buffer = Buffer.from(input.base64, 'base64');

  // Primary: Groq Whisper
  if (env.GROQ_API_KEY) {
    try {
      const form = new FormData();
      const blob = new Blob([buffer], { type: input.mimeType });
      const ext = input.mimeType.includes('wav') ? 'wav' : input.mimeType.includes('mp3') ? 'mp3' : 'webm';
      form.append('file', blob, `voice.${ext}`);
      form.append('model', env.GROQ_AUDIO_MODEL);

      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
        body: form,
        signal: AbortSignal.timeout(25000),
      });

      if (res.ok) {
        const data = (await res.json()) as { text?: string };
        if (data.text && data.text.trim()) {
          return { transcript: data.text.trim(), provider: 'groq' };
        }
      }
    } catch {
      // Fall through to Gemini
    }
  }

  // Fallback: Gemini Audio Transcription
  if (env.GEMINI_API_KEY) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: 'Transcribe this audio accurately. Return only the spoken transcript text.' },
                { inline_data: { mime_type: input.mimeType, data: input.base64 } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      }
    );

    if (res.ok) {
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) {
        return { transcript: text, provider: 'gemini' };
      }
    }
  }

  throw new AppError(502, 'Audio transcription failed across configured AI providers');
}

async function callGroqText(userPrompt: string): Promise<MultimodalAnalysis> {
  if (!env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY not configured');
  }

  const models = [env.GROQ_TEXT_MODEL, 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
  let lastError = 'Groq request failed';

  for (const model of models) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (content) {
        return normalizeAndParseAnalysis(content);
      }
      lastError = `Empty response from Groq (${model})`;
    } else {
      const errText = await res.text();
      lastError = `Groq API error (${res.status}): ${errText.slice(0, 200)}`;
    }
  }

  throw new Error(lastError);
}

async function callGeminiMultimodal(userPrompt: string, images: MultimodalInput['images']): Promise<MultimodalAnalysis> {
  if (!env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY not configured');
  }

  const parts: Array<Record<string, unknown>> = [{ text: `${SYSTEM_PROMPT}\n\n${userPrompt}` }];
  for (const img of images) {
    parts.push({
      inline_data: { mime_type: img.mimeType, data: img.base64 },
    });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(45000),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) {
    throw new Error('Empty response from Gemini');
  }

  return normalizeAndParseAnalysis(content);
}

async function callNvidiaMultimodal(
  userPrompt: string,
  images: MultimodalInput['images']
): Promise<MultimodalAnalysis> {
  if (!env.NVIDIA_API_KEY) {
    throw new Error('NVIDIA_API_KEY not configured');
  }

  const useVision = images.length > 0;
  const model = useVision ? 'nvidia/nemotron-3.5-super-vl-120b-a12b' : env.NVIDIA_MODEL;
  const userContent: unknown = useVision
    ? [
        { type: 'text', text: userPrompt },
        ...images.map((img) => ({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
        })),
      ]
    : userPrompt;

  const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.NVIDIA_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 3000,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userContent },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`NVIDIA API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Empty response from NVIDIA Nemotron');
  }

  return normalizeAndParseAnalysis(content);
}

export async function analyzeResourceMultimodal(input: MultimodalInput): Promise<MultimodalResult> {
  const start = Date.now();
  const userPrompt = buildUserPrompt(input);

  const errors: string[] = [];

  if (env.GEMINI_API_KEY) {
    try {
      const analysis = await callGeminiMultimodal(userPrompt, input.images);
      return { analysis, provider: 'gemini', durationMs: Date.now() - start };
    } catch (err) {
      errors.push(`gemini: ${(err as Error).message}`);
    }
  }

  if ((input.images.length === 0 || input.previousAnalysis) && env.GROQ_API_KEY) {
    try {
      const analysis = await callGroqText(userPrompt);
      return { analysis, provider: 'groq', durationMs: Date.now() - start };
    } catch (err) {
      errors.push(`groq: ${(err as Error).message}`);
    }
  }

  if (env.NVIDIA_API_KEY) {
    try {
      const analysis = await callNvidiaMultimodal(userPrompt, input.images);
      return { analysis, provider: 'nvidia', durationMs: Date.now() - start };
    } catch (err) {
      errors.push(`nvidia-fallback: ${(err as Error).message}`);
    }
  }

  // Final text fallback when vision endpoints are 503/unavailable but text context exists
  if ((input.description || input.transcript || input.title) && env.GROQ_API_KEY) {
    try {
      const analysis = await callGroqText(userPrompt);
      return { analysis, provider: 'groq', durationMs: Date.now() - start };
    } catch (err) {
      errors.push(`groq-text-fallback: ${(err as Error).message}`);
    }
  }

  throw new AppError(
    502,
    'Chitti could not inspect that media right now. Please try a clearer photo or add a brief text description.',
    { errors }
  );
}
