import math
from typing import List, Optional
from ..db import store
from ..schemas import MultimodalAnalysis

DEFAULT_LAT = 17.4485
DEFAULT_LNG = 78.3908

PATHWAY_TYPE_PREFERENCES = {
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


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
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
    for s in store.stakeholders:
        dist = haversine_km(origin_lat, origin_lng, s["lat"], s["lng"])
        reasons = []
        score = 20

        if s["stakeholderType"] in preferred_types:
            score += 35
            reasons.append(f"Aligned with {recommended_pathway} pathway ({s['stakeholderType']})")

        accepted = s["acceptedMaterials"] or []
        matched_mats = [m for m in accepted if m.lower() in tokens]
        if matched_mats:
            score += min(30, len(matched_mats) * 12)
            reasons.append(f"Accepts {', '.join(matched_mats[:3])}")

        radius = s["serviceRadiusKm"]
        if dist <= radius:
            score += max(5, round(15 * (1 - dist / radius)))
            reasons.append(f"Within {radius}km service radius ({dist}km away)")
        else:
            score -= 15
            reasons.append(f"Outside standard {radius}km radius ({dist}km away)")

        if "LITHIUM_BATTERY" in hazards and s["stakeholderType"] == "RECYCLER":
            score += 15
            reasons.append("Authorised for hazardous / e-waste handling")

        if s["verified"]:
            score += 5

        scored.append(
            {
                **s,
                "distanceKm": dist,
                "matchScore": max(0, min(100, score)),
                "matchReasons": reasons or ["General local circular partner"],
            }
        )

    scored.sort(key=lambda x: x["matchScore"], reverse=True)
    return scored[:limit]
