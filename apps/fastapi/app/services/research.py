import json
import re
import time
from datetime import datetime, timezone
from typing import List, Tuple
import httpx
from ..config import settings
from ..schemas import MultimodalAnalysis

RESEARCH_PROMPT = """You are Chitti's Research, Repair Diagnostics & Market Intelligence Agent for India.
Given the item analysis below, research and estimate ALL COSTS IN INDIAN RUPEES (INR / ₹):
1. Product specifications summary.
2. Repair diagnostics: possible faults, repair complexity (LOW/MEDIUM/HIGH/SPECIALIST_ONLY), whether DIY is safe, safe step-by-step instructions (ONLY if DIY is genuinely safe), estimated parts & labour costs in INR (Indian Rupees), and whether a qualified technician is recommended.
3. Market intelligence: estimated second-hand resale range in INR (e.g. "₹1,500 - ₹2,500"), new replacement cost range in INR (e.g. "₹4,500 - ₹7,000"), recoverable scrap/material value range in INR, demand level (LOW/MEDIUM/HIGH), estimated local transport cost in INR, and brief market notes.
4. Recommended local service types.

SAFETY RULES:
- Never recommend unsafe DIY repairs (e.g. opening lithium-ion cells, high-voltage work, pressurized vessels, or toxic chemicals).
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
}"""


def _extract_json(text: str) -> dict:
    trimmed = text.strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
    candidate = m.group(1).strip() if m else trimmed
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("Research response did not contain a JSON object")
    return json.loads(candidate[start : end + 1])


def _parse_cost(val: object, fallback: float = 0.0) -> float:
    if isinstance(val, (int, float)):
        return max(0.0, float(val))
    cleaned = re.sub(r"[^0-9.]", "", str(val or ""))
    try:
        return max(0.0, float(cleaned)) if cleaned else fallback
    except ValueError:
        return fallback


def _normalize_research(
    raw: dict,
    citations: List[dict],
    researched_at: str,
    provider: str,
    grounding_used: bool,
) -> dict:
    rd = raw.get("repairDiagnostics") if isinstance(raw.get("repairDiagnostics"), dict) else {}
    mi = raw.get("marketIntelligence") if isinstance(raw.get("marketIntelligence"), dict) else {}

    complexity = str(rd.get("repairComplexity") or "MEDIUM").upper()
    if complexity not in ("LOW", "MEDIUM", "HIGH", "SPECIALIST_ONLY"):
        complexity = "MEDIUM"

    demand = str(mi.get("demandLevel") or "MEDIUM").upper()
    if demand not in ("LOW", "MEDIUM", "HIGH"):
        demand = "MEDIUM"

    return {
        "productSpecsSummary": str(raw.get("productSpecsSummary") or "Resource specifications assessed."),
        "repairDiagnostics": {
            "possibleFaults": rd.get("possibleFaults") if isinstance(rd.get("possibleFaults"), list) else [],
            "repairComplexity": complexity,
            "diySafe": bool(rd.get("diySafe", False)),
            "safeSteps": rd.get("safeSteps") if isinstance(rd.get("safeSteps"), list) else [],
            "estimatedPartsCostUsd": _parse_cost(rd.get("estimatedPartsCostUsd"), 500),
            "estimatedLabourCostUsd": _parse_cost(rd.get("estimatedLabourCostUsd"), 400),
            "qualifiedTechnicianRecommended": bool(rd.get("qualifiedTechnicianRecommended", True)),
            "safetyPrecautions": str(
                rd.get("safetyPrecautions") or "Follow standard electrical and mechanical safety precautions."
            ),
        },
        "marketIntelligence": {
            "secondHandValueRangeUsd": str(mi.get("secondHandValueRangeUsd") or "₹1,000 - ₹2,500"),
            "replacementCostRangeUsd": str(mi.get("replacementCostRangeUsd") or "₹4,000 - ₹8,000"),
            "recoverableMaterialValueUsd": str(mi.get("recoverableMaterialValueUsd") or "₹200 - ₹600"),
            "demandLevel": demand,
            "estimatedTransportCostUsd": _parse_cost(mi.get("estimatedTransportCostUsd"), 200),
            "marketNotes": str(mi.get("marketNotes") or "Local secondary market demand varies by condition."),
        },
        "localServiceTypes": raw.get("localServiceTypes") if isinstance(raw.get("localServiceTypes"), list) else [],
        "citations": citations,
        "researchedAt": researched_at,
        "provider": provider,
        "groundingUsed": grounding_used,
    }


def enforce_research_safety(report: dict, analysis: MultimodalAnalysis) -> dict:
    hazards = [h for h in analysis.hazardFlags if h != "NONE"]
    blocks_diy = any(h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "PRESSURIZED"))
    if not blocks_diy:
        return report

    report["repairDiagnostics"] = {
        **report["repairDiagnostics"],
        "diySafe": False,
        "repairComplexity": "SPECIALIST_ONLY",
        "qualifiedTechnicianRecommended": True,
        "safeSteps": [
            "Do not disassemble or puncture hazardous components.",
            "Isolate the item in a dry, ventilated area away from heat sources.",
            "Contact an authorised technician or certified hazardous/e-waste facility.",
        ],
        "safetyPrecautions": f"Mandatory safety override ({', '.join(hazards)}): DIY repair is unsafe.",
    }
    return report


async def run_research_and_diagnostics(
    analysis: MultimodalAnalysis, item_title: str
) -> Tuple[dict, int]:
    start = time.monotonic()
    now = datetime.now(timezone.utc).isoformat()
    context = f"{RESEARCH_PROMPT}\n\nItem Title: {item_title}\nAnalysis:\n{analysis.model_dump_json()}"

    async with httpx.AsyncClient(timeout=20.0) as client:
        if settings.GEMINI_API_KEY:
            # 1. Gemini Grounded
            try:
                res = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent",
                    params={"key": settings.GEMINI_API_KEY},
                    json={
                        "contents": [{"parts": [{"text": context}]}],
                        "tools": [{"google_search": {}}],
                        "generationConfig": {"temperature": 0.2},
                    },
                )
                if res.status_code == 200:
                    cand = (res.json().get("candidates") or [{}])[0]
                    parts = cand.get("content", {}).get("parts") or []
                    raw_text = "\n".join(p.get("text", "") for p in parts)
                    parsed = _extract_json(raw_text)
                    chunks = cand.get("groundingMetadata", {}).get("groundingChunks") or []
                    citations = [
                        {
                            "title": (c.get("web", {}).get("title") or "Web Source").strip(),
                            "url": c["web"]["uri"],
                            "accessedAt": now,
                        }
                        for c in chunks
                        if c.get("web", {}).get("uri")
                    ][:5]
                    report = _normalize_research(
                        parsed, citations, now, "gemini-grounded", len(citations) > 0
                    )
                    return enforce_research_safety(report, analysis), max(
                        1, round((time.monotonic() - start) * 1000)
                    )
            except Exception:
                pass

            # 2. Gemini Structured JSON
            try:
                res = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent",
                    params={"key": settings.GEMINI_API_KEY},
                    json={
                        "contents": [{"parts": [{"text": context}]}],
                        "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"},
                    },
                )
                if res.status_code == 200:
                    cand = (res.json().get("candidates") or [{}])[0]
                    raw_text = (cand.get("content", {}).get("parts") or [{}])[0].get("text") or ""
                    parsed = _extract_json(raw_text)
                    report = _normalize_research(parsed, [], now, "gemini-reasoning", False)
                    return enforce_research_safety(report, analysis), max(
                        1, round((time.monotonic() - start) * 1000)
                    )
            except Exception:
                pass

        # 3. Groq fallback
        if settings.GROQ_API_KEY:
            for model in (settings.GROQ_TEXT_MODEL, "openai/gpt-oss-20b", "qwen/qwen3.8-27b"):
                try:
                    res = await client.post(
                        "https://api.groq.com/openai/v1/chat/completions",
                        headers={
                            "Content-Type": "application/json",
                            "Authorization": f"Bearer {settings.GROQ_API_KEY}",
                        },
                        json={
                            "model": model,
                            "temperature": 0.2,
                            "response_format": {"type": "json_object"},
                            "messages": [
                                {"role": "system", "content": RESEARCH_PROMPT},
                                {"role": "user", "content": context},
                            ],
                        },
                    )
                    if res.status_code == 200:
                        content = res.json()["choices"][0]["message"].get("content") or ""
                        parsed = _extract_json(content)
                        report = _normalize_research(parsed, [], now, "groq-reasoning", False)
                        return enforce_research_safety(report, analysis), max(
                            1, round((time.monotonic() - start) * 1000)
                        )
                except Exception:
                    pass

        # 4. NVIDIA Nemotron fallback
        if settings.NVIDIA_API_KEY:
            try:
                res = await client.post(
                    "https://integrate.api.nvidia.com/v1/chat/completions",
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {settings.NVIDIA_API_KEY}",
                    },
                    json={
                        "model": settings.NVIDIA_MODEL,
                        "temperature": 0.2,
                        "max_tokens": 3000,
                        "messages": [
                            {"role": "system", "content": RESEARCH_PROMPT},
                            {"role": "user", "content": context},
                        ],
                    },
                )
                if res.status_code == 200:
                    content = res.json()["choices"][0]["message"].get("content") or ""
                    parsed = _extract_json(content)
                    report = _normalize_research(parsed, [], now, "nvidia-nemotron", False)
                    return enforce_research_safety(report, analysis), max(
                        1, round((time.monotonic() - start) * 1000)
                    )
            except Exception:
                pass

    raise RuntimeError("Research agent could not complete with configured AI providers")
