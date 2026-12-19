import base64
import json
import re
import time
from typing import List, Optional, Tuple
import httpx
from fastapi import HTTPException
from ..config import settings
from ..schemas import ClarifyAnswer, MultimodalAnalysis

SYSTEM_PROMPT = """You are Chitti, the CircularOS Multimodal Resource Intelligence Agent.
Analyze the provided image(s), voice transcript, and/or text description of physical item(s) or materials.

MANDATORY SAFETY & TRUST RULES:
1. NEVER claim that a photograph proves hidden internal damage (e.g. internal motor burnout, hidden PCB corrosion, internal battery cell state). Put unverified internal possibilities under "assumptionsAndEstimates".
2. Clearly separate "detectedFacts" (directly visible or explicitly stated by the user) from "assumptionsAndEstimates" (inferred materials, weight, internal state, or estimates).
3. Detect multiple objects if present in the scene.
4. Flag any hazards from: NONE, LITHIUM_BATTERY, ELECTRICAL, CHEMICAL, SHARP_GLASS_OR_METAL, PRESSURIZED, E_WASTE. If any hazard other than NONE is present, provide a clear "safetyNotice" advising appropriate caution.
5. Ask at most 4 concise Yes/No "clarifyingQuestions" (strictly < 5 questions, and every question MUST be answerable with Yes or No, e.g. "Does the device power on when plugged in? (Yes/No)").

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
}"""


def _extract_json_object(text: str) -> dict:
    trimmed = text.strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
    candidate = m.group(1).strip() if m else trimmed
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("Response did not contain a JSON object")
    return json.loads(candidate[start : end + 1])


def _clamp_conf(val: object, fallback: float = 0.75) -> float:
    try:
        n = float(val)  # type: ignore[arg-type]
    except Exception:
        return fallback
    if 1 < n <= 100:
        return round(n / 100.0, 2)
    return max(0.0, min(1.0, n))


def _normalize_analysis(raw_text: str) -> MultimodalAnalysis:
    raw = _extract_json_object(raw_text)
    if isinstance(raw.get("objects"), list):
        norm_objs = []
        for obj in raw["objects"]:
            o = obj if isinstance(obj, dict) else {}
            norm_objs.append(
                {
                    **o,
                    "estimatedQuantity": max(1, round(float(o.get("estimatedQuantity") or 1))),
                    "materials": o.get("materials") if o.get("materials") else ["Unknown"],
                    "visibleDamage": o.get("visibleDamage") if isinstance(o.get("visibleDamage"), list) else [],
                    "confidence": _clamp_conf(o.get("confidence"), 0.75),
                }
            )
        raw["objects"] = norm_objs

    if not raw.get("primaryMaterials"):
        raw["primaryMaterials"] = ["Unknown"]
    if not raw.get("detectedFacts"):
        raw["detectedFacts"] = [str(raw.get("summary") or "Submitted for circular assessment")]
    if not isinstance(raw.get("assumptionsAndEstimates"), list):
        raw["assumptionsAndEstimates"] = []
    if not raw.get("hazardFlags"):
        raw["hazardFlags"] = ["NONE"]
    if raw.get("safetyNotice") == "":
        raw["safetyNotice"] = None
    if isinstance(raw.get("clarifyingQuestions"), list):
        raw["clarifyingQuestions"] = raw["clarifyingQuestions"][:4]
    raw["overallConfidence"] = _clamp_conf(raw.get("overallConfidence"), 0.75)

    return MultimodalAnalysis.model_validate(raw)


def _build_prompt(
    title: Optional[str],
    description: Optional[str],
    transcript: Optional[str],
    image_count: int,
    previous_analysis: Optional[dict],
    clarifications: Optional[List[ClarifyAnswer]],
) -> str:
    parts: List[str] = []
    if title:
        parts.append(f"Item title: {title}")
    if description:
        parts.append(f"User description: {description}")
    if transcript:
        parts.append(f"Voice transcript: {transcript}")
    if image_count > 0:
        parts.append(f"Attached images: {image_count} image(s) provided for visual inspection.")
    if previous_analysis and clarifications:
        parts.append(f"Previous analysis JSON:\n{json.dumps(previous_analysis)}")
        qa = "\n".join(f"- Q: {c.question}\n  A: {c.answer}" for c in clarifications)
        parts.append(f"User answers to clarifying questions:\n{qa}")
        parts.append("Update the analysis incorporating these user-confirmed facts and adjust confidence accordingly.")
    if not parts:
        raise HTTPException(status_code=400, detail="Provide at least an image, voice recording, or text description.")
    return "\n\n".join(parts)


async def transcribe_audio(raw_b64: str, mime_type: str) -> str:
    audio_bytes = base64.b64decode(raw_b64)
    ext = "wav" if "wav" in mime_type else "mp3" if "mp3" in mime_type else "webm"

    async with httpx.AsyncClient(timeout=25.0) as client:
        if settings.GROQ_API_KEY:
            try:
                res = await client.post(
                    "https://api.groq.com/openai/v1/audio/transcriptions",
                    headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
                    files={"file": (f"voice.{ext}", audio_bytes, mime_type)},
                    data={"model": settings.GROQ_AUDIO_MODEL},
                )
                if res.status_code == 200:
                    text = (res.json().get("text") or "").strip()
                    if text:
                        return text
            except Exception:
                pass

        if settings.GEMINI_API_KEY:
            res = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent",
                params={"key": settings.GEMINI_API_KEY},
                json={
                    "contents": [
                        {
                            "parts": [
                                {"text": "Transcribe this audio accurately. Return only the spoken transcript text."},
                                {"inline_data": {"mime_type": mime_type, "data": raw_b64}},
                            ]
                        }
                    ]
                },
            )
            if res.status_code == 200:
                cands = res.json().get("candidates") or []
                text = (cands[0].get("content", {}).get("parts", [{}])[0].get("text") or "").strip()
                if text:
                    return text

    raise HTTPException(status_code=502, detail="Audio transcription failed across configured AI providers")


async def _call_gemini(prompt: str, images: List[Tuple[str, str]]) -> MultimodalAnalysis:
    parts: List[dict] = [{"text": f"{SYSTEM_PROMPT}\n\n{prompt}"}]
    for mime_type, b64 in images:
        parts.append({"inline_data": {"mime_type": mime_type, "data": b64}})

    async with httpx.AsyncClient(timeout=35.0) as client:
        res = await client.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent",
            params={"key": settings.GEMINI_API_KEY},
            json={
                "contents": [{"parts": parts}],
                "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"},
            },
        )
    if res.status_code != 200:
        raise RuntimeError(f"Gemini API error ({res.status_code}): {res.text[:200]}")
    cands = res.json().get("candidates") or []
    content = cands[0].get("content", {}).get("parts", [{}])[0].get("text") or ""
    if not content:
        raise RuntimeError("Empty response from Gemini")
    return _normalize_analysis(content)


async def _call_groq_text(prompt: str) -> MultimodalAnalysis:
    models = [settings.GROQ_TEXT_MODEL, "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]
    last_err = "Groq request failed"
    async with httpx.AsyncClient(timeout=20.0) as client:
        for model in models:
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
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": prompt},
                    ],
                },
            )
            if res.status_code == 200:
                content = res.json()["choices"][0]["message"].get("content") or ""
                if content:
                    return _normalize_analysis(content)
            else:
                last_err = f"Groq API error ({res.status_code}): {res.text[:200]}"
    raise RuntimeError(last_err)


async def _call_nvidia(prompt: str, images: List[Tuple[str, str]]) -> MultimodalAnalysis:
    use_vision = len(images) > 0
    model = "nvidia/nemotron-3.5-super-vl-120b-a12b" if use_vision else settings.NVIDIA_MODEL
    user_content: object = (
        [{"type": "text", "text": prompt}]
        + [{"type": "image_url", "image_url": {"url": f"data:{m};base64,{b}"}} for m, b in images]
        if use_vision
        else prompt
    )
    async with httpx.AsyncClient(timeout=35.0) as client:
        res = await client.post(
            "https://integrate.api.nvidia.com/v1/chat/completions",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {settings.NVIDIA_API_KEY}",
            },
            json={
                "model": model,
                "temperature": 0.2,
                "max_tokens": 3000,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": user_content},
                ],
            },
        )
    if res.status_code != 200:
        raise RuntimeError(f"NVIDIA API error ({res.status_code}): {res.text[:200]}")
    content = res.json()["choices"][0]["message"].get("content") or ""
    if not content:
        raise RuntimeError("Empty response from NVIDIA Nemotron")
    return _normalize_analysis(content)


async def analyze_resource_multimodal(
    title: Optional[str] = None,
    description: Optional[str] = None,
    transcript: Optional[str] = None,
    images: Optional[List[Tuple[str, str]]] = None,
    previous_analysis: Optional[dict] = None,
    clarifications: Optional[List[ClarifyAnswer]] = None,
) -> Tuple[MultimodalAnalysis, str, int]:
    start = time.monotonic()
    imgs = images or []
    prompt = _build_prompt(title, description, transcript, len(imgs), previous_analysis, clarifications)
    errors: List[str] = []

    if settings.GEMINI_API_KEY:
        try:
            analysis = await _call_gemini(prompt, imgs)
            return analysis, "gemini", max(1, round((time.monotonic() - start) * 1000))
        except Exception as e:
            errors.append(f"gemini: {e}")

    if (len(imgs) == 0 or previous_analysis is not None) and settings.GROQ_API_KEY:
        try:
            analysis = await _call_groq_text(prompt)
            return analysis, "groq", max(1, round((time.monotonic() - start) * 1000))
        except Exception as e:
            errors.append(f"groq: {e}")

    if settings.NVIDIA_API_KEY:
        try:
            analysis = await _call_nvidia(prompt, imgs)
            return analysis, "nvidia", max(1, round((time.monotonic() - start) * 1000))
        except Exception as e:
            errors.append(f"nvidia: {e}")

    if (description or transcript or title) and settings.GROQ_API_KEY:
        try:
            analysis = await _call_groq_text(prompt)
            return analysis, "groq", max(1, round((time.monotonic() - start) * 1000))
        except Exception as e:
            errors.append(f"groq-text-fallback: {e}")

    raise HTTPException(
        status_code=502,
        detail="Chitti could not inspect that media right now. Please try a clearer photo or add a brief text description.",
    )
