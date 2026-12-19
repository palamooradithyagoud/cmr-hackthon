import base64
import json
import math
import re
import secrets
import string
import time
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

import httpx
from pydantic import BaseModel, Field

from app.config import settings

UPLOAD_MIME_EXT = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "audio/webm": ".webm",
    "audio/wav": ".wav",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
}

CONDITION_GRADES = (
    "EXCELLENT",
    "GOOD",
    "FAIR",
    "DAMAGED_REPAIRABLE",
    "SEVERELY_DAMAGED",
    "UNKNOWN",
)

HAZARD_CATEGORIES = (
    "NONE",
    "LITHIUM_BATTERY",
    "ELECTRICAL",
    "CHEMICAL",
    "SHARP_GLASS_OR_METAL",
    "PRESSURIZED",
    "E_WASTE",
)

DEFAULT_LAT = 17.4485
DEFAULT_LNG = 78.3908

CATEGORY_BASE_REPLACEMENT_INR: Dict[str, int] = {
    "phones": 18000,
    "electronics": 14000,
    "appliance": 6500,
    "tool": 5500,
    "furniture": 11500,
    "plastic": 1200,
    "paper & books": 900,
    "metals & scrap": 3200,
    "general": 4500,
}

PATHWAY_TYPE_PREFERENCES: Dict[str, List[str]] = {
    "REPAIR": ["REPAIRER"],
    "REFURBISH": ["REPAIRER", "MANUFACTURER"],
    "REUSE": ["NGO", "BUYER"],
    "RESELL": ["BUYER"],
    "DONATE": ["NGO"],
    "EXCHANGE": ["BUYER", "NGO"],
    "REMANUFACTURE": ["MANUFACTURER", "REPAIRER"],
    "RECYCLE": ["RECYCLER", "COLLECTOR"],
    "RESPONSIBLE_DISPOSAL": ["RECYCLER", "COLLECTOR"],
}

SEED_STAKEHOLDERS: List[dict] = [
    {
        "id": "stk_deccan_repair",
        "orgName": "Deccan Appliance & Motor Repair Guild",
        "stakeholderType": "REPAIRER",
        "acceptedMaterials": [
            "electronics",
            "appliance",
            "copper",
            "aluminum",
            "motor",
            "fan",
            "phone",
        ],
        "serviceRadiusKm": 20.0,
        "capacityKg": 300.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Madhapur, Hyderabad",
        "lat": 17.4483,
        "lng": 78.3915,
        "verified": True,
    },
    {
        "id": "stk_telangana_ewaste",
        "orgName": "Telangana Authorised E-Waste & Battery Recyclers",
        "stakeholderType": "RECYCLER",
        "acceptedMaterials": [
            "e-waste",
            "lithium",
            "battery",
            "electronics",
            "pcb",
            "plastic",
            "metal",
            "phone",
        ],
        "serviceRadiusKm": 40.0,
        "capacityKg": 5000.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Jeedimetla Industrial Area",
        "lat": 17.5162,
        "lng": 78.4451,
        "verified": True,
    },
    {
        "id": "stk_greenloop_paper",
        "orgName": "GreenLoop Paper & Packaging Recovery",
        "stakeholderType": "COLLECTOR",
        "acceptedMaterials": [
            "cardboard",
            "paper",
            "books",
            "corrugated",
            "packaging",
            "plastic",
        ],
        "serviceRadiusKm": 30.0,
        "capacityKg": 2500.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Kukatpally, Hyderabad",
        "lat": 17.4948,
        "lng": 78.3996,
        "verified": True,
    },
    {
        "id": "stk_hyd_ngo",
        "orgName": "Hyderabad Community Reuse & Skills NGO",
        "stakeholderType": "NGO",
        "acceptedMaterials": [
            "furniture",
            "wood",
            "textile",
            "chair",
            "table",
            "appliance",
            "books",
        ],
        "serviceRadiusKm": 25.0,
        "capacityKg": 800.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Banjara Hills, Hyderabad",
        "lat": 17.4156,
        "lng": 78.4347,
        "verified": True,
    },
    {
        "id": "stk_craft_timber",
        "orgName": "Circular Craft & Timber Refurbishers",
        "stakeholderType": "REPAIRER",
        "acceptedMaterials": ["wood", "teak", "furniture", "chair", "table", "brass"],
        "serviceRadiusKm": 25.0,
        "capacityKg": 600.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Jubilee Hills, Hyderabad",
        "lat": 17.4326,
        "lng": 78.4071,
        "verified": True,
    },
    {
        "id": "stk_metro_exchange",
        "orgName": "Metro Secondary Materials Exchange",
        "stakeholderType": "BUYER",
        "acceptedMaterials": [
            "aluminum",
            "copper",
            "steel",
            "cardboard",
            "plastic",
            "wood",
            "electronics",
            "metal",
        ],
        "serviceRadiusKm": 35.0,
        "capacityKg": 4000.0,
        "availabilityStatus": "AVAILABLE",
        "locationLabel": "Begumpet, Hyderabad",
        "lat": 17.4447,
        "lng": 78.4664,
        "verified": True,
    },
]

SYSTEM_PROMPT = """You are Chitti, ANGADI's Multimodal Resource Intelligence Agent for circular reuse, repair, resale, and scrap recycling.
Analyze the provided image(s), voice transcript, and/or text description.

FIRST CHECK RELEVANCE (CRITICAL):
- If the user sent a greeting ("hi", "hello", "hey"), farewell ("bye", "goodbye"), thank-you, small talk, random/gibberish text, OR an image that does NOT clearly depict a physical product, appliance, phone, furniture, recyclable scrap, or repairable material (e.g. a selfie/portrait, meme, chat screenshot, random scenery/sky, blank wall, food, animal, blurry unrecognizable photo):
  Set "isMarketplaceItem": false, choose "inputType" from ("GREETING", "FAREWELL", "IRRELEVANT_TEXT", "IRRELEVANT_IMAGE"), and write a short helpful "friendlyReply" explaining politely that ANGADI AI inspects physical items or scrap materials to help sell, auction, repair, or recycle them. Do NOT invent fake objects, fake defects, or fake categories.
- Otherwise, set "isMarketplaceItem": true and "inputType": "ITEM".

MANDATORY SAFETY & TRUST RULES (for physical items):
1. NEVER claim that a photograph proves hidden internal damage. Put unverified internal possibilities under "assumptionsAndEstimates".
2. Clearly separate "detectedFacts" (directly visible or explicitly stated) from "assumptionsAndEstimates".
3. Flag any hazards from: NONE, LITHIUM_BATTERY, ELECTRICAL, CHEMICAL, SHARP_GLASS_OR_METAL, PRESSURIZED, E_WASTE.
4. Ask at most 4 concise Yes/No "clarifyingQuestions" (answerable with Yes or No).

Return ONLY valid JSON:
{
  "isMarketplaceItem": true,
  "inputType": "ITEM" | "GREETING" | "FAREWELL" | "IRRELEVANT_TEXT" | "IRRELEVANT_IMAGE",
  "friendlyReply": "string or null",
  "summary": "string",
  "objects": [
    {
      "name": "string",
      "category": "Phones" | "Metals & Scrap" | "Furniture" | "Plastic" | "Paper & Books" | "Electronics",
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
  "hazardFlags": ["NONE"],
  "safetyNotice": "string or null",
  "clarifyingQuestions": ["string"],
  "overallConfidence": 0.82
}"""

RESEARCH_PROMPT = """You are Chitti's Research, Repair Diagnostics & Market Intelligence Agent for India.
Estimate ALL COSTS IN INDIAN RUPEES (INR). Do NOT fabricate URLs.
Return ONLY valid JSON:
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


class DetectedObject(BaseModel):
    name: str
    category: str
    estimatedQuantity: int = Field(default=1, ge=1)
    materials: List[str] = Field(default_factory=lambda: ["Mixed Material"])
    visibleDamage: List[str] = Field(default_factory=list)
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)


class MultimodalAnalysis(BaseModel):
    isMarketplaceItem: bool = True
    inputType: str = "ITEM"
    friendlyReply: Optional[str] = None
    summary: str
    objects: List[DetectedObject]
    primaryMaterials: List[str]
    conditionGrade: str
    conditionRationale: str
    detectedFacts: List[str]
    assumptionsAndEstimates: List[str] = Field(default_factory=list)
    hazardFlags: List[str] = Field(default_factory=lambda: ["NONE"])
    safetyNotice: Optional[str] = None
    clarifyingQuestions: List[str] = Field(default_factory=list)
    overallConfidence: float = Field(default=0.8, ge=0.0, le=1.0)


class MemoryStore:
    def __init__(self) -> None:
        self.investigations: Dict[str, dict] = {}
        self.stakeholders: List[dict] = [dict(s) for s in SEED_STAKEHOLDERS]
        self.issues: List[dict] = [
            {
                "id": "iss_seed_1",
                "issueType": "DUMPING",
                "description": "Recurring construction & packaging waste pile near Nala road corner",
                "locationLabel": "Madhapur Sector 2",
                "lat": 17.449,
                "lng": 78.391,
                "status": "OPEN",
            },
            {
                "id": "iss_seed_2",
                "issueType": "HAZARD",
                "description": "Discarded fluorescent tubes and small batteries beside transformer",
                "locationLabel": "Kukatpally Phase 3",
                "lat": 17.495,
                "lng": 78.4,
                "status": "OPEN",
            },
        ]
        self.demands: List[dict] = [
            {
                "id": "dem_seed_1",
                "businessName": "Deccan Pulp & Packaging Mill",
                "materialCategory": "Corrugated Cardboard & Kraft Paper",
                "quantityNeededKg": 1200,
                "maxPricePerKg": 20,
                "locationLabel": "Jeedimetla Industrial Area",
                "lat": 17.5162,
                "lng": 78.4451,
                "active": True,
            },
            {
                "id": "dem_seed_2",
                "businessName": "Hyderabad ReCraft Timber Works",
                "materialCategory": "Reclaimed Teak & Hardwood",
                "quantityNeededKg": 400,
                "maxPricePerKg": 110,
                "locationLabel": "Jubilee Hills",
                "lat": 17.4326,
                "lng": 78.4071,
                "active": True,
            },
        ]


ai_store = MemoryStore()


def new_id(prefix: str = "ai_") -> str:
    alphabet = string.ascii_lowercase + string.digits
    return prefix + "".join(secrets.choice(alphabet) for _ in range(16))


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _extract_json_object(text: str) -> dict:
    trimmed = text.strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
    candidate = m.group(1).strip() if m else trimmed
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("Response did not contain a JSON object")
    return json.loads(candidate[start : end + 1])


def _clamp_conf(val: object, fallback: float = 0.78) -> float:
    try:
        n = float(val)  # type: ignore[arg-type]
    except Exception:
        return fallback
    if 1 < n <= 100:
        return round(n / 100.0, 2)
    return max(0.0, min(1.0, n))


def _normalize_analysis(raw_text: str) -> MultimodalAnalysis:
    raw = _extract_json_object(raw_text)
    is_item_val = raw.get("isMarketplaceItem")
    is_item = True if is_item_val is None else bool(is_item_val)
    input_type = str(raw.get("inputType") or ("ITEM" if is_item else "IRRELEVANT_TEXT")).upper()
    if input_type not in ("ITEM", "GREETING", "FAREWELL", "IRRELEVANT_TEXT", "IRRELEVANT_IMAGE"):
        input_type = "ITEM" if is_item else "IRRELEVANT_TEXT"
    if input_type != "ITEM":
        is_item = False
    raw["isMarketplaceItem"] = is_item
    raw["inputType"] = input_type
    if raw.get("friendlyReply") == "":
        raw["friendlyReply"] = None

    if isinstance(raw.get("objects"), list):
        norm_objs = []
        for obj in raw["objects"]:
            o = obj if isinstance(obj, dict) else {}
            norm_objs.append(
                {
                    "name": str(o.get("name") or "Resource Item"),
                    "category": str(o.get("category") or "Electronics"),
                    "estimatedQuantity": max(1, round(float(o.get("estimatedQuantity") or 1))),
                    "materials": o.get("materials") if o.get("materials") else ["Mixed Material"],
                    "visibleDamage": o.get("visibleDamage") if isinstance(o.get("visibleDamage"), list) else [],
                    "confidence": _clamp_conf(o.get("confidence"), 0.8),
                }
            )
        raw["objects"] = norm_objs or [
            {"name": "Resource Item", "category": "Electronics", "estimatedQuantity": 1, "materials": ["Mixed Material"], "visibleDamage": [], "confidence": 0.75}
        ]
    else:
        raw["objects"] = [
            {"name": "General Query", "category": "Electronics", "estimatedQuantity": 1, "materials": ["None"], "visibleDamage": [], "confidence": 0.9}
        ]
    if not raw.get("summary"):
        raw["summary"] = str(raw.get("friendlyReply") or "Unable to identify an item from this input.")
    if not raw.get("conditionRationale"):
        raw["conditionRationale"] = raw["summary"]
    if not raw.get("primaryMaterials"):
        raw["primaryMaterials"] = ["Mixed Material"] if is_item else ["None"]
    cond = str(raw.get("conditionGrade") or ("FAIR" if is_item else "UNKNOWN")).upper()
    raw["conditionGrade"] = cond if cond in CONDITION_GRADES else ("FAIR" if is_item else "UNKNOWN")
    if not raw.get("detectedFacts"):
        raw["detectedFacts"] = [str(raw.get("summary") or "Submitted for circular assessment")]
    if not isinstance(raw.get("assumptionsAndEstimates"), list):
        raw["assumptionsAndEstimates"] = []
    if not raw.get("hazardFlags"):
        raw["hazardFlags"] = ["NONE"]
    if raw.get("safetyNotice") == "":
        raw["safetyNotice"] = None
    if isinstance(raw.get("clarifyingQuestions"), list):
        raw["clarifyingQuestions"] = [] if not is_item else raw["clarifyingQuestions"][:4]
    raw["overallConfidence"] = _clamp_conf(raw.get("overallConfidence"), 0.8)
    return MultimodalAnalysis.model_validate(raw)


_GREETING_RE = re.compile(
    r"^(?:hi+|hlo+|helo+|hello+|hey+|hai+|hii+|yo+|sup+|namaste|hola|good\s*(?:morning|afternoon|evening|day)|how\s+are\s+you|what'?s\s+up|hru)[!.,?\s]*$",
    re.IGNORECASE,
)
_FAREWELL_RE = re.compile(
    r"^(?:bye+|byee+|good\s*bye|see\s*(?:ya|you)|cya|good\s*night|gn|tc|take\s*care|tata|ok\s*bye)[!.,?\s]*$",
    re.IGNORECASE,
)
_THANKS_RE = re.compile(
    r"^(?:thanks?|thank\s*you|thx|tq|ty|ok+|okay+|cool+|nice+|great|fine|done|np)[!.,?\s]*$",
    re.IGNORECASE,
)
_ITEM_HINT_KEYWORDS = (
    "phone", "iphone", "android", "mobile", "screen", "laptop", "pc", "computer", "tablet",
    "fan", "motor", "mixer", "fridge", "ac", "washing", "tv", "monitor", "battery", "drill",
    "ups", "charger", "cable", "wire", "copper", "brass", "iron", "steel", "scrap", "metal",
    "aluminum", "aluminium", "cardboard", "box", "paper", "book", "newspaper", "carton",
    "chair", "table", "desk", "sofa", "wood", "teak", "shelf", "cabinet", "furniture",
    "plastic", "hdpe", "pet", "bottle", "crate", "drum", "broken", "crack", "repair",
    "fix", "sell", "auction", "recycle", "reuse", "scrap", "waste", "appliance", "device",
    "bag", "shoe", "cycle", "bike", "tyre", "glass", "ewaste", "e-waste", "kg", "gram",
)


def _non_item_analysis(input_type: str, reply: str, summary: str) -> MultimodalAnalysis:
    return MultimodalAnalysis(
        isMarketplaceItem=False,
        inputType=input_type,
        friendlyReply=reply,
        summary=summary,
        objects=[
            DetectedObject(
                name="Conversational Input",
                category="Electronics",
                estimatedQuantity=1,
                materials=["None"],
                visibleDamage=[],
                confidence=0.95,
            )
        ],
        primaryMaterials=["None"],
        conditionGrade="UNKNOWN",
        conditionRationale=reply,
        detectedFacts=[],
        assumptionsAndEstimates=[],
        hazardFlags=["NONE"],
        safetyNotice=None,
        clarifyingQuestions=[],
        overallConfidence=0.95,
    )


def _classify_non_item_text(text: str) -> Optional[MultimodalAnalysis]:
    cleaned = (text or "").strip()
    if not cleaned:
        return None
    if _GREETING_RE.match(cleaned):
        return _non_item_analysis(
            "GREETING",
            "Hi! I'm ANGADI AI. Upload a photo, record a voice note, or describe any item or scrap material (like an old phone, ceiling fan, chair, plastic, or metal scrap) to get repair, resale, and recycling options.",
            "Greeting received.",
        )
    if _FAREWELL_RE.match(cleaned):
        return _non_item_analysis(
            "FAREWELL",
            "Bye! Whenever you want to check an item's value, repair feasibility, or sell it on ANGADI, just come back and share a photo or description.",
            "Farewell received.",
        )
    if _THANKS_RE.match(cleaned):
        return _non_item_analysis(
            "GREETING",
            "You're welcome! Send a photo or describe another item anytime if you'd like to sell, auction, repair, or recycle it.",
            "Acknowledgment received.",
        )

    lower = cleaned.lower()
    if any(kw in lower for kw in _ITEM_HINT_KEYWORDS):
        return None

    # Catch obvious random gibberish / non-item single tokens (no spaces, repeated chars, pure numbers, test strings)
    alpha_only = re.sub(r"[^a-z]", "", lower)
    if (
        len(cleaned) <= 2
        or re.fullmatch(r"[\d\W_]+", cleaned)
        or lower in {"test", "testing", "asdf", "qwerty", "abc", "xyz", "aaa", "lol", "hmm", "idk", "none", "random"}
        or (len(alpha_only) >= 3 and len(set(alpha_only)) <= 1)
    ):
        return _non_item_analysis(
            "IRRELEVANT_TEXT",
            "That looks like a random message rather than a physical item or scrap material. Tell me what item you have (e.g. 'broken ceiling fan', '10kg copper scrap', 'old wooden chair') or attach a photo.",
            "Unrecognized non-item message.",
        )

    return None


def _heuristic_analysis(
    title: Optional[str],
    description: Optional[str],
    transcript: Optional[str],
    image_count: int,
    previous_analysis: Optional[dict] = None,
    clarifications: Optional[List[dict]] = None,
) -> MultimodalAnalysis:
    text = " ".join(x for x in [title, description, transcript] if x).strip()
    lower = text.lower()

    if previous_analysis and clarifications:
        updated = dict(previous_analysis)
        yes_count = sum(1 for c in clarifications if str(c.get("answer", "")).strip().lower() == "yes")
        no_count = sum(1 for c in clarifications if str(c.get("answer", "")).strip().lower() == "no")
        facts = list(updated.get("detectedFacts") or [])
        for c in clarifications:
            facts.append(f"Confirmed ({c.get('answer')}): {c.get('question', '').rstrip('?')}")
        updated["detectedFacts"] = facts[:8]
        updated["clarifyingQuestions"] = []
        if yes_count > no_count:
            if updated.get("conditionGrade") in ("UNKNOWN", "SEVERELY_DAMAGED"):
                updated["conditionGrade"] = "DAMAGED_REPAIRABLE"
            updated["overallConfidence"] = min(0.95, float(updated.get("overallConfidence") or 0.78) + 0.1)
        else:
            updated["overallConfidence"] = min(0.92, float(updated.get("overallConfidence") or 0.78) + 0.08)
        return MultimodalAnalysis.model_validate(updated)

    # Identify category, item name, materials, and condition heuristically
    if any(k in lower for k in ("phone", "iphone", "android", "smartphone", "screen", "mobile")):
        name = title or "Smartphone / Mobile Device"
        category = "Phones"
        materials = ["Aluminum", "Glass", "Lithium-Ion Battery", "PCB Electronics"]
        hazards = ["LITHIUM_BATTERY", "E_WASTE"]
        questions = [
            "Does the display light up or vibrate when connected to a charger?",
            "Is the back glass or battery swollen or bent?",
        ]
    elif any(k in lower for k in ("fan", "ceiling fan", "motor", "mixer", "fridge", "ac", "washing")):
        name = title or ("Ceiling Fan Unit" if "fan" in lower else "Electric Appliance")
        category = "Electronics"
        materials = ["Copper Winding", "Aluminum", "Mild Steel", "Bearings"]
        hazards = ["ELECTRICAL"]
        questions = [
            "Does the shaft spin freely by hand when power is switched off?",
            "Is there any burnt smell or visible scorch marks near the coil housing?",
        ]
    elif any(k in lower for k in ("drill", "battery", "lithium", "cordless", "power bank", "ups")):
        name = title or ("Cordless Lithium Drill" if "drill" in lower else "Battery Power Tool")
        category = "Electronics"
        materials = ["ABS Polymer", "Lithium-Ion Cells", "Copper Motor", "Steel Chuck"]
        hazards = ["LITHIUM_BATTERY", "E_WASTE"]
        questions = [
            "Are the battery pack contacts clean without rust or swelling?",
            "Does the motor engage briefly when tested with a known working pack?",
        ]
    elif any(k in lower for k in ("cardboard", "box", "boxes", "paper", "book", "books", "newspaper", "carton")):
        name = title or ("Corrugated Cardboard Lot" if "cardboard" in lower or "box" in lower else "Paper & Books Bundle")
        category = "Paper & Books"
        materials = ["Corrugated Kraft Fiber", "Cellulose Paper"]
        hazards = ["NONE"]
        questions = [
            "Is the material completely dry and free from oil or food stains?",
            "Are the bundles flattened or stacked for easy pickup?",
        ]
    elif any(k in lower for k in ("chair", "table", "desk", "sofa", "wood", "teak", "shelf", "cabinet")):
        name = title or ("Teak Wooden Chair" if "chair" in lower else "Solid Wood Furniture")
        category = "Furniture"
        materials = ["Teak Hardwood", "Wood Joinery", "Steel Fasteners"]
        hazards = ["NONE"]
        questions = [
            "Are the main structural joints free from termite or water rot?",
            "Can the damaged section be reinforced with wood glue and brackets?",
        ]
    elif any(k in lower for k in ("plastic", "hdpe", "pet", "bottle", "crate", "container", "drum")):
        name = title or "Recyclable Plastic Lot"
        category = "Plastic"
        materials = ["HDPE / PP Polymer"]
        hazards = ["NONE"]
        questions = [
            "Are all containers rinsed and free from chemical residues?",
            "Is the plastic sorted by rigid crates vs soft film?",
        ]
    elif any(k in lower for k in ("copper", "wire", "brass", "iron", "steel", "scrap", "metal", "aluminum")):
        name = title or "Sorted Metal & Scrap Lot"
        category = "Metals & Scrap"
        materials = ["Aluminum", "Copper", "Steel Alloy"]
        hazards = ["SHARP_GLASS_OR_METAL"]
        questions = [
            "Is the metal separated from heavy plastic or rubber insulation?",
            "Do you estimate total weight is above 5 kg?",
        ]
    else:
        if image_count == 0:
            return _non_item_analysis(
                "IRRELEVANT_TEXT",
                "I couldn't find a specific product, appliance, furniture, or recyclable material in that message. Please describe the item (or upload a clear photo) so I can help with repair, pricing, or selling.",
                "No recognizable item in text.",
            )
        if not text:
            return _non_item_analysis(
                "IRRELEVANT_IMAGE",
                "I couldn't clearly recognize a sellable or recyclable item from this photo. Please share a clearer photo of an item, device, furniture, or scrap material and add a quick note (e.g. 'old phone' or 'iron scrap').",
                "Could not identify a marketplace item in the uploaded image.",
            )
        name = title or (f"Scanned Visual Item ({image_count} photo{'s' if image_count > 1 else ''})" if image_count else "Submitted Household Resource")
        category = "Electronics" if image_count else "Furniture"
        materials = ["Mixed Polymer", "Metal Frame"]
        hazards = ["NONE"]
        questions = [
            "Is the item still partially functional when tested safely?",
            "Are you open to either local repair or selling it directly on ANGADI?",
        ]

    if any(k in lower for k in ("broken", "cracked", "bent", "hum", "dies", "not spin", "fault", "dead", "damaged", "missing")):
        condition = "DAMAGED_REPAIRABLE"
        wear = ["Reported functional fault or structural wear"]
        rationale = "Description indicates localized fault or mechanical wear with high recovery potential."
    elif any(k in lower for k in ("burn", "fire", "shattered", "crushed", "swollen", "melted")):
        condition = "SEVERELY_DAMAGED"
        wear = ["Severe thermal, battery, or structural damage noted"]
        rationale = "Severe failure indicators prioritize component recovery or authorised recycling."
    elif any(k in lower for k in ("surplus", "clean", "dry", "new", "working", "unused", "good")):
        condition = "GOOD"
        wear = []
        rationale = "Material appears intact and clean for immediate reuse, resale, or high-grade recycling."
    else:
        condition = "FAIR"
        wear = ["Normal signs of prior use"]
        rationale = "Assessed as usable or lightly worn pending hands-on inspection."

    safety_notice = None
    if "LITHIUM_BATTERY" in hazards:
        safety_notice = "Contains lithium-ion cells. Do not puncture, crush, or attempt DIY battery disassembly."
    elif "ELECTRICAL" in hazards:
        safety_notice = "Disconnect from mains power completely before inspecting motor housing or capacitors."
    elif "SHARP_GLASS_OR_METAL" in hazards:
        safety_notice = "Wear protective gloves when sorting sharp metallic edges or glass fragments."

    qty_match = re.search(r"(\d+)\s*(?:kg|pcs|pieces|units|boxes)", lower)
    qty = int(qty_match.group(1)) if qty_match else 1
    qty = max(1, min(qty, 500))

    detected_facts = []
    if text:
        detected_facts.append(f"User report: \"{text[:140]}\"")
    if image_count > 0:
        detected_facts.append(f"{image_count} visual attachment(s) queued for inspection")
    detected_facts.append(f"Classified under ANGADI category: {category}")

    assumptions = [
        f"Estimated primary composition: {', '.join(materials[:3])}",
        "Internal wiring/structural integrity inferred from description pending physical check",
    ]

    return MultimodalAnalysis(
        summary=f"{name} assessed as {condition.replace('_', ' ').lower()} with strong circular recovery potential in {category}.",
        objects=[
            DetectedObject(
                name=name,
                category=category,
                estimatedQuantity=qty,
                materials=materials,
                visibleDamage=wear,
                confidence=0.84,
            )
        ],
        primaryMaterials=materials,
        conditionGrade=condition,
        conditionRationale=rationale,
        detectedFacts=detected_facts,
        assumptionsAndEstimates=assumptions,
        hazardFlags=hazards,
        safetyNotice=safety_notice,
        clarifyingQuestions=questions[:2],
        overallConfidence=0.83,
    )


async def transcribe_audio(raw_b64: str, mime_type: str) -> str:
    audio_bytes = base64.b64decode(raw_b64)
    ext = "wav" if "wav" in mime_type else "mp3" if "mp3" in mime_type else "webm"

    async with httpx.AsyncClient(timeout=20.0) as client:
        if settings.gemini_api_key:
            try:
                res = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent",
                    params={"key": settings.gemini_api_key},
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
            except Exception:
                pass

        if settings.groq_api_key:
            try:
                res = await client.post(
                    "https://api.groq.com/openai/v1/audio/transcriptions",
                    headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                    files={"file": (f"voice.{ext}", audio_bytes, mime_type)},
                    data={"model": settings.groq_audio_model},
                )
                if res.status_code == 200:
                    text = (res.json().get("text") or "").strip()
                    if text:
                        return text
            except Exception:
                pass

    return "Voice note attached (local audio note captured for assessment)."


async def analyze_resource_multimodal(
    title: Optional[str] = None,
    description: Optional[str] = None,
    transcript: Optional[str] = None,
    images: Optional[List[Tuple[str, str]]] = None,
    previous_analysis: Optional[dict] = None,
    clarifications: Optional[List[dict]] = None,
) -> Tuple[MultimodalAnalysis, str, int]:
    start = time.monotonic()
    imgs = images or []

    # Fast deterministic guard for greetings / farewells / random non-item text when no media is attached
    if len(imgs) == 0 and not transcript and previous_analysis is None:
        combined_text = " ".join(x for x in [title, description] if x).strip()
        non_item = _classify_non_item_text(combined_text)
        if non_item is not None:
            return non_item, "angadi-guard", max(1, round((time.monotonic() - start) * 1000))

    parts: List[str] = []
    if title:
        parts.append(f"Item title: {title}")
    if description:
        parts.append(f"User description: {description}")
    if transcript:
        parts.append(f"Voice transcript: {transcript}")
    if imgs:
        parts.append(f"Attached images: {len(imgs)} image(s) provided.")
    if previous_analysis and clarifications:
        parts.append(f"Previous analysis JSON:\n{json.dumps(previous_analysis)}")
        qa = "\n".join(f"- Q: {c.get('question')}\n  A: {c.get('answer')}" for c in clarifications)
        parts.append(f"User answers:\n{qa}")
    prompt = "\n\n".join(parts)

    # 1. Primary: Gemini
    if settings.gemini_api_key and prompt:
        try:
            g_parts: List[dict] = [{"text": f"{SYSTEM_PROMPT}\n\n{prompt}"}]
            for mime_type, b64 in imgs:
                g_parts.append({"inline_data": {"mime_type": mime_type, "data": b64}})
            async with httpx.AsyncClient(timeout=25.0) as client:
                res = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent",
                    params={"key": settings.gemini_api_key},
                    json={"contents": [{"parts": g_parts}], "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"}},
                )
            if res.status_code == 200:
                cands = res.json().get("candidates") or []
                content = cands[0].get("content", {}).get("parts", [{}])[0].get("text") or ""
                if content:
                    return _normalize_analysis(content), f"gemini:{settings.gemini_model}", max(1, round((time.monotonic() - start) * 1000))
        except Exception:
            pass

    # 2. Secondary: Groq
    if (len(imgs) == 0 or previous_analysis is not None or description or transcript) and settings.groq_api_key and prompt:
        async with httpx.AsyncClient(timeout=20.0) as client:
            for model in (settings.groq_text_model, "openai/gpt-oss-20b"):
                try:
                    res = await client.post(
                        "https://api.groq.com/openai/v1/chat/completions",
                        headers={"Content-Type": "application/json", "Authorization": f"Bearer {settings.groq_api_key}"},
                        json={
                            "model": model,
                            "temperature": 0.2,
                            "response_format": {"type": "json_object"},
                            "messages": [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": prompt}],
                        },
                    )
                    if res.status_code == 200:
                        content = res.json()["choices"][0]["message"].get("content") or ""
                        if content:
                            return _normalize_analysis(content), f"groq:{model}", max(1, round((time.monotonic() - start) * 1000))
                except Exception:
                    pass

    # 3. Tertiary: NVIDIA Nemotron
    if settings.nvidia_api_key and prompt:
        try:
            use_vision = len(imgs) > 0
            nv_model = "nvidia/nemotron-3.5-super-vl-120b-a12b" if use_vision else settings.nvidia_model
            user_content: object = (
                [{"type": "text", "text": prompt}]
                + [{"type": "image_url", "image_url": {"url": f"data:{m};base64,{b}"}} for m, b in imgs]
                if use_vision
                else prompt
            )
            async with httpx.AsyncClient(timeout=25.0) as client:
                res = await client.post(
                    "https://integrate.api.nvidia.com/v1/chat/completions",
                    headers={"Content-Type": "application/json", "Authorization": f"Bearer {settings.nvidia_api_key}"},
                    json={
                        "model": nv_model,
                        "temperature": 0.2,
                        "max_tokens": 2500,
                        "messages": [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": user_content}],
                    },
                )
            if res.status_code == 200:
                content = res.json()["choices"][0]["message"].get("content") or ""
                if content:
                    return _normalize_analysis(content), f"nvidia:{nv_model}", max(1, round((time.monotonic() - start) * 1000))
        except Exception:
            pass

    analysis = _heuristic_analysis(title, description, transcript, len(imgs), previous_analysis, clarifications)
    return analysis, "angadi-local-intel", max(1, round((time.monotonic() - start) * 1000))


def _estimate_replacement_cost(analysis: MultimodalAnalysis) -> int:
    cat = (analysis.objects[0].category if analysis.objects else "general").lower()
    for key, val in CATEGORY_BASE_REPLACEMENT_INR.items():
        if key in cat or cat in key:
            return val
    return CATEGORY_BASE_REPLACEMENT_INR["general"]


def evaluate_circular_pathways(analysis: MultimodalAnalysis) -> dict:
    hazards = [h for h in analysis.hazardFlags if h != "NONE"]
    has_critical_hazard = any(h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "PRESSURIZED"))
    replacement_cost = _estimate_replacement_cost(analysis)
    qty = max(1, sum(o.estimatedQuantity for o in analysis.objects))
    cond = analysis.conditionGrade
    is_functional = cond in ("EXCELLENT", "GOOD")
    is_fair = cond == "FAIR"
    is_repairable = cond == "DAMAGED_REPAIRABLE"
    is_severe = cond == "SEVERELY_DAMAGED"

    materials_text = ", ".join(analysis.primaryMaterials).lower()
    has_high_value_metal = any(m in materials_text for m in ("copper", "aluminum", "steel", "brass"))

    scrap_gross = (900 if has_high_value_metal else 320) * (1 if qty == 1 else max(1, qty // 3))
    resale_gross = (
        round(replacement_cost * 0.55)
        if is_functional
        else round(replacement_cost * 0.38)
        if is_fair
        else round(replacement_cost * 0.25)
        if is_repairable
        else 0
    )
    repair_cost = (
        round(replacement_cost * 0.24)
        if is_repairable
        else round(replacement_cost * 0.14)
        if is_fair
        else round(replacement_cost * 0.72)
    )
    transport_std = 180

    candidates: List[dict] = [
        {
            "pathway": "REUSE",
            "label": "Direct Reuse",
            "feasible": is_functional or is_fair,
            "score": 92 if is_functional else 78 if is_fair else 18,
            "estimatedGrossValue": replacement_cost,
            "estimatedCost": 0,
            "estimatedTransportCost": 0,
            "netRecoveryValue": replacement_cost,
            "co2AvoidedKg": round(12.5 * min(qty, 10), 1),
            "rationale": "Item is usable as-is, avoiding new manufacturing with zero processing cost." if (is_functional or is_fair) else "Visible fault limits direct reuse before repair.",
        },
        {
            "pathway": "REPAIR",
            "label": "Repair & Restore",
            "feasible": (is_repairable or is_fair) and not has_critical_hazard,
            "score": 16 if has_critical_hazard else 91 if is_repairable else 76 if is_fair else 20,
            "estimatedGrossValue": round(replacement_cost * 0.78),
            "estimatedCost": repair_cost,
            "estimatedTransportCost": transport_std,
            "netRecoveryValue": round(replacement_cost * 0.78) - repair_cost - transport_std,
            "co2AvoidedKg": round(10.8 * min(qty, 10), 1),
            "rationale": (
                "Hazardous component detected; repair requires an authorised technician or recycler."
                if has_critical_hazard
                else f"Estimated repair (~₹{repair_cost:,}) is far cheaper than replacing (~₹{replacement_cost:,})."
                if is_repairable
                else "Direct resale or recycling is simpler for current condition."
            ),
        },
        {
            "pathway": "RESELL",
            "label": "Sell / Auction on ANGADI",
            "feasible": is_functional or is_fair or is_repairable,
            "score": 88 if is_functional else 84 if is_fair else 72 if is_repairable else 15,
            "estimatedGrossValue": resale_gross,
            "estimatedCost": 0,
            "estimatedTransportCost": transport_std,
            "netRecoveryValue": max(0, resale_gross - transport_std),
            "co2AvoidedKg": round(9.4 * min(qty, 10), 1),
            "rationale": "Strong local buyer demand on ANGADI for direct sale or live bidding.",
        },
        {
            "pathway": "RECYCLE",
            "label": "Authorised Material Recycling",
            "feasible": True,
            "score": 82 if (is_severe or has_high_value_metal or "Paper" in (analysis.objects[0].category if analysis.objects else "")) else 56,
            "estimatedGrossValue": scrap_gross,
            "estimatedCost": 0,
            "estimatedTransportCost": 150,
            "netRecoveryValue": max(0, scrap_gross - 150),
            "co2AvoidedKg": round(6.2 * min(qty, 10), 1),
            "rationale": f"Recovers {', '.join(analysis.primaryMaterials[:2])} cleanly into circular supply chains.",
        },
        {
            "pathway": "DONATE",
            "label": "Donate Locally",
            "feasible": is_functional or is_fair,
            "score": 70 if (is_functional or is_fair) else 15,
            "estimatedGrossValue": round(replacement_cost * 0.4),
            "estimatedCost": 0,
            "estimatedTransportCost": 100,
            "netRecoveryValue": 0,
            "co2AvoidedKg": 8.0,
            "rationale": "Useful for community schools, NGOs, and neighbourhood makerspaces.",
        },
    ]

    if has_critical_hazard:
        candidates.append(
            {
                "pathway": "RESPONSIBLE_DISPOSAL",
                "label": "Authorised E-Waste & Hazard Handoff",
                "feasible": True,
                "score": 93 if is_severe else 79,
                "estimatedGrossValue": 350,
                "estimatedCost": 0,
                "estimatedTransportCost": 150,
                "netRecoveryValue": 200,
                "co2AvoidedKg": 7.4,
                "rationale": f"Safest handling route for {', '.join(hazards)} via certified recyclers.",
            }
        )

    candidates.sort(key=lambda c: c["score"], reverse=True)
    top = candidates[0]
    verdict = (
        "HAZARD_DISPOSAL"
        if has_critical_hazard and is_severe
        else "REPAIR_RECOMMENDED"
        if top["pathway"] == "REPAIR"
        else "REUSE_DIRECTLY"
        if top["pathway"] in ("REUSE", "RESELL", "DONATE")
        else "REPLACE_OR_RECYCLE"
    )

    return {
        "recommendedPathway": top["pathway"],
        "repairVsReplaceVerdict": verdict,
        "estimatedReplacementCost": replacement_cost,
        "pathways": candidates,
        "explanation": f"{top['label']} scores {top['score']}/100 based on {cond.replace('_', ' ').lower()} condition, INR value recovery, and CO₂ impact.",
        "uncertaintyNote": "Cost benchmarks reflect local Indian market averages and refine after physical technician/buyer inspection.",
        "generatedAt": now_iso(),
    }


def _heuristic_research(analysis: MultimodalAnalysis, item_title: str) -> dict:
    replacement_cost = _estimate_replacement_cost(analysis)
    hazards = [h for h in analysis.hazardFlags if h != "NONE"]
    blocks_diy = any(h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "PRESSURIZED"))
    cond = analysis.conditionGrade
    cat = (analysis.objects[0].category if analysis.objects else "General")

    parts_cost = round(replacement_cost * (0.06 if cond in ("GOOD", "FAIR") else 0.14))
    labour_cost = round(replacement_cost * (0.05 if cond in ("GOOD", "FAIR") else 0.10))
    resale_low = round(replacement_cost * (0.45 if cond == "GOOD" else 0.25))
    resale_high = round(replacement_cost * (0.65 if cond == "GOOD" else 0.42))
    rep_low = round(replacement_cost * 0.85)
    rep_high = round(replacement_cost * 1.25)

    return {
        "productSpecsSummary": f"{item_title} ({cat}) — Primary materials: {', '.join(analysis.primaryMaterials[:3])}. Condition: {cond.replace('_', ' ').title()}.",
        "repairDiagnostics": {
            "possibleFaults": (
                ["Capacitor or bearing wear", "Power switch / loose terminal contact"]
                if "fan" in item_title.lower() or cat == "Electronics"
                else ["Battery cell degradation", "Charging connector fatigue"]
                if "Phones" in cat or "LITHIUM_BATTERY" in hazards
                else ["Loose structural joint", "Surface finish scuffing"]
                if "Furniture" in cat
                else ["Minor functional wear"]
            ),
            "repairComplexity": "SPECIALIST_ONLY" if blocks_diy else ("LOW" if cond in ("GOOD", "FAIR") else "MEDIUM"),
            "diySafe": not blocks_diy and cond != "SEVERELY_DAMAGED",
            "safeSteps": (
                [
                    "Isolate item from power and avoid puncturing cells.",
                    "Book a certified local specialist via ANGADI Repair.",
                ]
                if blocks_diy
                else [
                    "Disconnect power/load safely and visually inspect exterior fasteners.",
                    "Clean dust from vents or contacts using a dry brush.",
                    "Test functionality briefly before taking to a nearby repair shop.",
                ]
            ),
            "estimatedPartsCostUsd": parts_cost,
            "estimatedLabourCostUsd": labour_cost,
            "qualifiedTechnicianRecommended": blocks_diy or cond in ("DAMAGED_REPAIRABLE", "SEVERELY_DAMAGED"),
            "safetyPrecautions": analysis.safetyNotice or "Disconnect power sources and work in a dry, well-lit area.",
        },
        "marketIntelligence": {
            "secondHandValueRangeUsd": f"₹{resale_low:,} - ₹{resale_high:,}",
            "replacementCostRangeUsd": f"₹{rep_low:,} - ₹{rep_high:,}",
            "recoverableMaterialValueUsd": f"₹{max(150, round(replacement_cost * 0.06)):,} - ₹{max(400, round(replacement_cost * 0.14)):,}",
            "demandLevel": "HIGH" if cat in ("Phones", "Electronics", "Furniture") else "MEDIUM",
            "estimatedTransportCostUsd": 180,
            "marketNotes": f"Strong circular buyer & technician availability in local {cat.lower()} markets.",
        },
        "localServiceTypes": [f"{cat} Repair Specialist", "Authorised Circular Recycler", "ANGADI Local Buyer"],
        "citations": [],
        "researchedAt": now_iso(),
        "provider": "angadi-market-bench",
        "groundingUsed": False,
    }


def _parse_cost(val: object, fallback: float = 0.0) -> float:
    if isinstance(val, (int, float)):
        return max(0.0, float(val))
    cleaned = re.sub(r"[^0-9.]", "", str(val or ""))
    try:
        return max(0.0, float(cleaned)) if cleaned else fallback
    except ValueError:
        return fallback


def _normalize_research(raw: dict, citations: List[dict], researched_at: str, provider: str, grounding_used: bool) -> dict:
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
            "safetyPrecautions": str(rd.get("safetyPrecautions") or "Follow standard electrical and mechanical safety precautions."),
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


async def run_research_and_diagnostics(analysis: MultimodalAnalysis, item_title: str) -> Tuple[dict, int]:
    start = time.monotonic()
    now = now_iso()
    context = f"{RESEARCH_PROMPT}\n\nItem Title: {item_title}\nAnalysis:\n{analysis.model_dump_json()}"

    async with httpx.AsyncClient(timeout=20.0) as client:
        # 1. Primary: Gemini (Grounded then Structured)
        if settings.gemini_api_key:
            try:
                res = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent",
                    params={"key": settings.gemini_api_key},
                    json={"contents": [{"parts": [{"text": context}]}], "tools": [{"google_search": {}}], "generationConfig": {"temperature": 0.2}},
                )
                if res.status_code == 200:
                    cand = (res.json().get("candidates") or [{}])[0]
                    parts = cand.get("content", {}).get("parts") or []
                    raw_text = "\n".join(p.get("text", "") for p in parts)
                    parsed = _extract_json_object(raw_text)
                    chunks = cand.get("groundingMetadata", {}).get("groundingChunks") or []
                    citations = [
                        {"title": (c.get("web", {}).get("title") or "Web Source").strip(), "url": c["web"]["uri"], "accessedAt": now}
                        for c in chunks if c.get("web", {}).get("uri")
                    ][:5]
                    return _normalize_research(parsed, citations, now, f"gemini-grounded:{settings.gemini_model}", len(citations) > 0), max(1, round((time.monotonic() - start) * 1000))
            except Exception:
                pass

            try:
                res = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent",
                    params={"key": settings.gemini_api_key},
                    json={"contents": [{"parts": [{"text": context}]}], "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"}},
                )
                if res.status_code == 200:
                    cand = (res.json().get("candidates") or [{}])[0]
                    raw_text = (cand.get("content", {}).get("parts") or [{}])[0].get("text") or ""
                    parsed = _extract_json_object(raw_text)
                    return _normalize_research(parsed, [], now, f"gemini:{settings.gemini_model}", False), max(1, round((time.monotonic() - start) * 1000))
            except Exception:
                pass

        # 2. Secondary: Groq
        if settings.groq_api_key:
            for model in (settings.groq_text_model, "openai/gpt-oss-20b"):
                try:
                    res = await client.post(
                        "https://api.groq.com/openai/v1/chat/completions",
                        headers={"Content-Type": "application/json", "Authorization": f"Bearer {settings.groq_api_key}"},
                        json={
                            "model": model,
                            "temperature": 0.2,
                            "response_format": {"type": "json_object"},
                            "messages": [{"role": "system", "content": RESEARCH_PROMPT}, {"role": "user", "content": context}],
                        },
                    )
                    if res.status_code == 200:
                        content = res.json()["choices"][0]["message"].get("content") or ""
                        parsed = _extract_json_object(content)
                        return _normalize_research(parsed, [], now, f"groq:{model}", False), max(1, round((time.monotonic() - start) * 1000))
                except Exception:
                    pass

        # 3. Tertiary: NVIDIA Nemotron
        if settings.nvidia_api_key:
            try:
                res = await client.post(
                    "https://integrate.api.nvidia.com/v1/chat/completions",
                    headers={"Content-Type": "application/json", "Authorization": f"Bearer {settings.nvidia_api_key}"},
                    json={
                        "model": settings.nvidia_model,
                        "temperature": 0.2,
                        "max_tokens": 2500,
                        "messages": [{"role": "system", "content": RESEARCH_PROMPT}, {"role": "user", "content": context}],
                    },
                )
                if res.status_code == 200:
                    content = res.json()["choices"][0]["message"].get("content") or ""
                    parsed = _extract_json_object(content)
                    return _normalize_research(parsed, [], now, f"nvidia:{settings.nvidia_model}", False), max(1, round((time.monotonic() - start) * 1000))
            except Exception:
                pass

    return _heuristic_research(analysis, item_title), max(1, round((time.monotonic() - start) * 1000))


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lng / 2) ** 2
    )
    return round(r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


def match_local_stakeholders(
    analysis: MultimodalAnalysis,
    recommended_pathway: str,
    user_lat: Optional[float] = None,
    user_lng: Optional[float] = None,
    limit: int = 4,
) -> List[dict]:
    origin_lat = user_lat if user_lat is not None else DEFAULT_LAT
    origin_lng = user_lng if user_lng is not None else DEFAULT_LNG

    tokens = " ".join(
        list(analysis.primaryMaterials)
        + [x for o in analysis.objects for x in ([o.name, o.category] + list(o.materials))]
    ).lower()
    preferred_types = PATHWAY_TYPE_PREFERENCES.get(recommended_pathway, [])
    hazards = [h for h in analysis.hazardFlags if h != "NONE"]

    scored = []
    for s in ai_store.stakeholders:
        dist = haversine_km(origin_lat, origin_lng, s["lat"], s["lng"])
        reasons = []
        score = 25
        if s["stakeholderType"] in preferred_types:
            score += 35
            reasons.append(f"Aligned with {recommended_pathway} ({s['stakeholderType']})")
        matched_mats = [m for m in s["acceptedMaterials"] if m.lower() in tokens]
        if matched_mats:
            score += min(28, len(matched_mats) * 12)
            reasons.append(f"Handles {', '.join(matched_mats[:3])}")
        if dist <= s["serviceRadiusKm"]:
            score += max(6, round(12 * (1 - dist / s["serviceRadiusKm"])))
            reasons.append(f"{dist} km away")
        if "LITHIUM_BATTERY" in hazards and s["stakeholderType"] == "RECYCLER":
            score += 15
            reasons.append("Certified e-waste / battery handler")
        scored.append({
            **s,
            "distanceKm": dist,
            "matchScore": max(0, min(100, score)),
            "matchReasons": reasons or ["Verified ANGADI local partner"],
        })
    scored.sort(key=lambda x: x["matchScore"], reverse=True)
    return scored[:limit]


async def run_multi_agent_pipeline(
    analysis: MultimodalAnalysis,
    item_title: str = "Scanned Resource",
    existing_research_report: Optional[dict] = None,
) -> dict:
    agent_steps = []
    t0 = time.monotonic()
    hazards = [h for h in analysis.hazardFlags if h != "NONE"]
    requires_facility = any(h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "E_WASTE", "PRESSURIZED"))
    diy_allowed = not any(h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "PRESSURIZED"))
    safety_assessment = {
        "hazards": hazards or ["NONE"],
        "requiresAuthorisedFacility": requires_facility,
        "diyRepairAllowed": diy_allowed,
        "advisory": analysis.safetyNotice or "No critical hazards detected from inspection.",
    }
    agent_steps.append({
        "stepName": "SAFETY_DIAGNOSTIC_AGENT",
        "status": "SUCCEEDED",
        "outputJson": safety_assessment,
        "durationMs": max(1, round((time.monotonic() - t0) * 1000)),
    })

    research_report = existing_research_report
    if research_report is None:
        research_report, dur = await run_research_and_diagnostics(analysis, item_title)
        agent_steps.append({
            "stepName": "RESEARCH_MARKET_AGENT",
            "status": "SUCCEEDED",
            "outputJson": {"provider": research_report.get("provider")},
            "durationMs": dur,
        })
    else:
        agent_steps.append({
            "stepName": "RESEARCH_MARKET_AGENT",
            "status": "SUCCEEDED",
            "outputJson": {"reused": True},
            "durationMs": 1,
        })

    t2 = time.monotonic()
    decision_ranking = evaluate_circular_pathways(analysis)
    top = decision_ranking["recommendedPathway"]
    agent_steps.append({
        "stepName": "CIRCULAR_DECISION_AGENT",
        "status": "SUCCEEDED",
        "outputJson": {"recommendedPathway": top, "topScore": decision_ranking["pathways"][0]["score"]},
        "durationMs": max(1, round((time.monotonic() - t2) * 1000)),
    })

    t3 = time.monotonic()
    matched_stakeholders = match_local_stakeholders(analysis, top)
    agent_steps.append({
        "stepName": "STAKEHOLDER_MATCHING_AGENT",
        "status": "SUCCEEDED",
        "outputJson": {"matchCount": len(matched_stakeholders)},
        "durationMs": max(1, round((time.monotonic() - t3) * 1000)),
    })

    t4 = time.monotonic()
    proposed_actions = [
        {
            "actionType": "OPEN_REPAIR",
            "label": "Find Nearest Repair Shop",
            "description": "Search live OpenStreetMap repair shops around your location using ANGADI Repair Locator.",
        },
        {
            "actionType": "LIST_AUCTION",
            "label": "Launch Live Auction on ANGADI",
            "description": "Open pre-filled auction creation so local buyers can bid immediately.",
        },
        {
            "actionType": "LIST_SALE",
            "label": "List for Direct Sale on ANGADI",
            "description": "Publish to Popular marketplace with suggested resale price and instant offers.",
        },
        {
            "actionType": "SCHEDULE_COLLECTION",
            "label": "Request Verified Recycler Pickup",
            "description": "Queue pickup with matched authorised local collectors and recyclers.",
        },
    ]
    agent_steps.append({
        "stepName": "ACTION_ORCHESTRATION_AGENT",
        "status": "SUCCEEDED",
        "outputJson": {"proposedActionCount": len(proposed_actions)},
        "durationMs": max(1, round((time.monotonic() - t4) * 1000)),
    })

    return {
        "decisionRanking": decision_ranking,
        "researchReport": research_report,
        "matchedStakeholders": matched_stakeholders,
        "safetyAssessment": safety_assessment,
        "proposedActions": proposed_actions,
        "agentSteps": agent_steps,
    }
