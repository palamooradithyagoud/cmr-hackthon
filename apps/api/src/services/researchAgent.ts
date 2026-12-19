import {
  ResearchReportSchema,
  type MultimodalAnalysis,
  type ResearchReport,
} from '@circularos/shared';
import { env } from '../config/env.js';

const RESEARCH_PROMPT = `You are Chitti's Research, Repair Diagnostics & Market Intelligence Agent for India.
Given the item analysis below, research and estimate ALL COSTS IN INDIAN RUPEES (INR / ₹):
1. Product specifications summary.
2. Repair diagnostics: possible faults, repair complexity (LOW/MEDIUM/HIGH/SPECIALIST_ONLY), whether DIY is safe, safe step-by-step instructions (ONLY if DIY is genuinely safe), estimated parts & labour costs in INR (Indian Rupees), and whether a qualified technician is recommended.
3. Market intelligence: estimated second-hand resale range in INR (e.g. "₹1,500 - ₹2,500"), new replacement cost range in INR (e.g. "₹4,500 - ₹7,000"), recoverable scrap/material value range in INR, demand level (LOW/MEDIUM/HIGH), estimated local transport cost in INR, and brief market notes.
4. Recommended local service types (e.g. "Small Appliance Repair Shop", "Authorised E-Waste Recycler", "Furniture Carpenter").

SAFETY RULES:
- Never recommend unsafe DIY repairs (e.g. opening lithium-ion cells, mains-powered capacitor/high-voltage work, pressurized vessels, or toxic chemicals).
- Do NOT invent or fabricate URLs in your JSON.

Return ONLY valid JSON matching:
{
  "productSpecsSummary": "string",
  "repairDiagnostics": {
    "possibleFaults": ["string"],
    "repairComplexity": "LOW" | "MEDIUM" | "HIGH" | "SPECIALIST_ONLY",
    "diySafe": true,
    "safeSteps": ["string"],
    "estimatedPartsCostUsd": 800,
    "estimatedLabourCostUsd": 500,
    "qualifiedTechnicianRecommended": false,
    "safetyPrecautions": "string"
  },
  "marketIntelligence": {
    "secondHandValueRangeUsd": "₹1,500 - ₹2,500",
    "replacementCostRangeUsd": "₹4,500 - ₹7,000",
    "recoverableMaterialValueUsd": "₹200 - ₹500",
    "demandLevel": "MEDIUM",
    "estimatedTransportCostUsd": 200,
    "marketNotes": "string"
  },
  "localServiceTypes": ["string"]
}`;

function extractJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Research response did not contain a JSON object');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
}

function parseCost(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, val);
  const num = Number(String(val ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? Math.max(0, num) : fallback;
}

function normalizeResearchPayload(
  raw: Record<string, unknown>,
  extra: {
    citations: Array<{ title: string; url: string; accessedAt: string }>;
    researchedAt: string;
    provider: ResearchReport['provider'];
    groundingUsed: boolean;
  }
): ResearchReport {
  const rd = (raw.repairDiagnostics ?? {}) as Record<string, unknown>;
  const mi = (raw.marketIntelligence ?? {}) as Record<string, unknown>;

  const complexity = String(rd.repairComplexity ?? 'MEDIUM').toUpperCase();
  const validComplexity = ['LOW', 'MEDIUM', 'HIGH', 'SPECIALIST_ONLY'].includes(complexity)
    ? complexity
    : 'MEDIUM';

  const demand = String(mi.demandLevel ?? 'MEDIUM').toUpperCase();
  const validDemand = ['LOW', 'MEDIUM', 'HIGH'].includes(demand) ? demand : 'MEDIUM';

  return ResearchReportSchema.parse({
    productSpecsSummary: String(raw.productSpecsSummary ?? 'Resource specifications assessed.'),
    repairDiagnostics: {
      possibleFaults: Array.isArray(rd.possibleFaults) ? rd.possibleFaults : [],
      repairComplexity: validComplexity,
      diySafe: Boolean(rd.diySafe ?? false),
      safeSteps: Array.isArray(rd.safeSteps) ? rd.safeSteps : [],
      estimatedPartsCostUsd: parseCost(rd.estimatedPartsCostUsd, 500),
      estimatedLabourCostUsd: parseCost(rd.estimatedLabourCostUsd, 400),
      qualifiedTechnicianRecommended: Boolean(rd.qualifiedTechnicianRecommended ?? true),
      safetyPrecautions: String(
        rd.safetyPrecautions ?? 'Follow standard electrical and mechanical safety precautions.'
      ),
    },
    marketIntelligence: {
      secondHandValueRangeUsd: String(mi.secondHandValueRangeUsd ?? '₹1,000 - ₹2,500'),
      replacementCostRangeUsd: String(mi.replacementCostRangeUsd ?? '₹4,000 - ₹8,000'),
      recoverableMaterialValueUsd: String(mi.recoverableMaterialValueUsd ?? '₹200 - ₹600'),
      demandLevel: validDemand,
      estimatedTransportCostUsd: parseCost(mi.estimatedTransportCostUsd, 200),
      marketNotes: String(mi.marketNotes ?? 'Local secondary market demand varies by condition.'),
    },
    localServiceTypes: Array.isArray(raw.localServiceTypes) ? raw.localServiceTypes : [],
    ...extra,
  });
}

export function enforceResearchSafety(
  report: ResearchReport,
  analysis: MultimodalAnalysis
): ResearchReport {
  const hazards = analysis.hazardFlags.filter((h) => h !== 'NONE');
  const blocksDiy =
    hazards.includes('LITHIUM_BATTERY') ||
    hazards.includes('CHEMICAL') ||
    hazards.includes('PRESSURIZED');

  if (!blocksDiy) {
    return report;
  }

  return {
    ...report,
    repairDiagnostics: {
      ...report.repairDiagnostics,
      diySafe: false,
      repairComplexity: 'SPECIALIST_ONLY',
      qualifiedTechnicianRecommended: true,
      safeSteps: [
        'Do not disassemble or puncture hazardous components.',
        'Isolate the item in a dry, ventilated area away from heat sources.',
        'Contact an authorised technician or certified hazardous/e-waste facility.',
      ],
      safetyPrecautions: `Mandatory safety override (${hazards.join(', ')}): DIY repair is unsafe.`,
    },
  };
}

export async function runResearchAndDiagnostics(
  analysis: MultimodalAnalysis,
  itemTitle: string
): Promise<{ report: ResearchReport; durationMs: number }> {
  const start = Date.now();
  const now = new Date().toISOString();
  const contextText = `${RESEARCH_PROMPT}\n\nItem Title: ${itemTitle}\nAnalysis:\n${JSON.stringify({
    summary: analysis.summary,
    objects: analysis.objects,
    primaryMaterials: analysis.primaryMaterials,
    conditionGrade: analysis.conditionGrade,
    detectedFacts: analysis.detectedFacts,
    hazardFlags: analysis.hazardFlags,
  })}`;

  // Primary: Gemini with Google Search Grounding for live citations
  if (env.GEMINI_API_KEY) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: contextText }] }],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(25000),
        }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
            groundingMetadata?: {
              groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
            };
          }>;
        };

        const candidate = data.candidates?.[0];
        const rawText = candidate?.content?.parts?.map((p) => p.text ?? '').join('\n') ?? '';
        const parsed = extractJsonObject(rawText);

        const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
        const citations = chunks
          .map((c) => c.web)
          .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
          .slice(0, 5)
          .map((w) => ({
            title: w.title?.trim() || 'Web Source',
            url: w.uri,
            accessedAt: now,
          }));

        const validated = normalizeResearchPayload(parsed, {
          citations,
          researchedAt: now,
          provider: 'gemini-grounded',
          groundingUsed: citations.length > 0,
        });

        return {
          report: enforceResearchSafety(validated, analysis),
          durationMs: Date.now() - start,
        };
      }
    } catch {
      // Fall through to Gemini Structured JSON
    }
  }

  // Secondary: Gemini Structured JSON (no search tool, guaranteed JSON)
  if (env.GEMINI_API_KEY) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: contextText }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(20000),
        }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const parsed = extractJsonObject(rawText);
        const validated = normalizeResearchPayload(parsed, {
          citations: [],
          researchedAt: now,
          provider: 'gemini-reasoning',
          groundingUsed: false,
        });

        return {
          report: enforceResearchSafety(validated, analysis),
          durationMs: Date.now() - start,
        };
      }
    } catch {
      // Fall through to Groq reasoning
    }
  }

  // Fallback: Groq structured reasoning (explicitly no fabricated citations)
  if (env.GROQ_API_KEY) {
    for (const model of [env.GROQ_TEXT_MODEL, 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']) {
      try {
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
              { role: 'system', content: RESEARCH_PROMPT },
              { role: 'user', content: contextText },
            ],
          }),
          signal: AbortSignal.timeout(20000),
        });

        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = data.choices?.[0]?.message?.content ?? '';
          const parsed = extractJsonObject(content);
          const validated = normalizeResearchPayload(parsed, {
            citations: [],
            researchedAt: now,
            provider: 'groq-reasoning',
            groundingUsed: false,
          });

          return {
            report: enforceResearchSafety(validated, analysis),
            durationMs: Date.now() - start,
          };
        }
      } catch {
        // Try next model or fall through
      }
    }
  }

  // Secondary Fallback: NVIDIA Nemotron
  if (env.NVIDIA_API_KEY) {
    try {
      const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.NVIDIA_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.NVIDIA_MODEL,
          temperature: 0.2,
          max_tokens: 3000,
          messages: [
            { role: 'system', content: RESEARCH_PROMPT },
            { role: 'user', content: contextText },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content ?? '';
        const parsed = extractJsonObject(content);
        const validated = normalizeResearchPayload(parsed, {
          citations: [],
          researchedAt: now,
          provider: 'nvidia-nemotron',
          groundingUsed: false,
        });

        return {
          report: enforceResearchSafety(validated, analysis),
          durationMs: Date.now() - start,
        };
      }
    } catch {
      // Fall through to error
    }
  }

  throw new Error('Research agent could not complete with configured AI providers');
}
