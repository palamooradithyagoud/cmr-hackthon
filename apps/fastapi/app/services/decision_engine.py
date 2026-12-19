from datetime import datetime, timezone
from typing import Dict, List
from ..schemas import MultimodalAnalysis

CATEGORY_BASE_REPLACEMENT_INR: Dict[str, int] = {
    "electronics": 14000,
    "appliance": 8500,
    "tool": 5500,
    "furniture": 12000,
    "textile": 2500,
    "packaging": 800,
    "metal": 3500,
    "general": 4500,
}


def _estimate_replacement_cost(analysis: MultimodalAnalysis) -> int:
    cat = (analysis.objects[0].category if analysis.objects else "general").lower()
    for key, val in CATEGORY_BASE_REPLACEMENT_INR.items():
        if key in cat:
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
    has_high_value_metal = any(
        m in materials_text for m in ("copper", "aluminum", "steel", "brass")
    )

    scrap_gross = (900 if has_high_value_metal else 250) * qty
    resale_gross = (
        round(replacement_cost * 0.55 * qty)
        if is_functional
        else round(replacement_cost * 0.35 * qty)
        if is_fair
        else round(replacement_cost * 0.25 * qty)
        if is_repairable
        else 0
    )

    repair_cost = (
        round(replacement_cost * 0.28 * qty)
        if is_repairable
        else round(replacement_cost * 0.15 * qty)
        if is_fair
        else round(replacement_cost * 0.75 * qty)
    )

    transport_std = 200
    transport_heavy = 350

    candidates: List[dict] = [
        {
            "pathway": "REUSE",
            "label": "Direct Reuse",
            "feasible": is_functional or is_fair,
            "score": 92 if is_functional else 78 if is_fair else 15,
            "estimatedGrossValue": replacement_cost * qty,
            "estimatedCost": 0,
            "estimatedTransportCost": 0,
            "netRecoveryValue": replacement_cost * qty,
            "co2AvoidedKg": round(12.5 * qty, 1),
            "rationale": (
                "Item appears usable as-is, avoiding new manufacturing with zero processing cost."
                if (is_functional or is_fair)
                else "Visible damage limits immediate direct reuse without repair."
            ),
        },
        {
            "pathway": "REPAIR",
            "label": "Repair & Restore",
            "feasible": (is_repairable or is_fair) and not has_critical_hazard,
            "score": 12 if has_critical_hazard else 90 if is_repairable else 76 if is_fair else 20 if is_severe else 40,
            "estimatedGrossValue": round(replacement_cost * 0.75 * qty),
            "estimatedCost": repair_cost,
            "estimatedTransportCost": transport_std,
            "netRecoveryValue": round(replacement_cost * 0.75 * qty) - repair_cost - transport_std,
            "co2AvoidedKg": round(10.8 * qty, 1),
            "rationale": (
                "DIY repair blocked due to hazardous components; use an authorised technician or facility."
                if has_critical_hazard
                else f"Estimated repair (~₹{repair_cost:,}) is significantly lower than replacement (~₹{replacement_cost * qty:,})."
                if is_repairable
                else "Repair is less economical than direct reuse or recycling for current condition."
            ),
            **(
                {"safetyWarning": f"Hazard detected ({', '.join(hazards)}). Do not attempt unsafe DIY disassembly."}
                if has_critical_hazard
                else {}
            ),
        },
        {
            "pathway": "REFURBISH",
            "label": "Professional Refurbish",
            "feasible": (is_repairable or is_fair) and not is_severe,
            "score": 82 if is_repairable else 74 if is_fair else 25,
            "estimatedGrossValue": round(replacement_cost * 0.65 * qty),
            "estimatedCost": round(repair_cost * 1.15),
            "estimatedTransportCost": transport_heavy,
            "netRecoveryValue": round(replacement_cost * 0.65 * qty) - round(repair_cost * 1.15) - transport_heavy,
            "co2AvoidedKg": round(9.6 * qty, 1),
            "rationale": "Certified refurbishment restores warranty-grade reliability and extends lifespan.",
        },
        {
            "pathway": "RESELL",
            "label": "Second-Hand Resale",
            "feasible": is_functional or is_fair or is_repairable,
            "score": 86 if is_functional else 80 if is_fair else 58 if is_repairable else 10,
            "estimatedGrossValue": resale_gross,
            "estimatedCost": 0,
            "estimatedTransportCost": transport_std,
            "netRecoveryValue": resale_gross - transport_std,
            "co2AvoidedKg": round(8.5 * qty, 1),
            "rationale": "Strong secondary-market demand recovers immediate cash value while keeping item in circulation.",
        },
        {
            "pathway": "DONATE",
            "label": "Community / NGO Donation",
            "feasible": is_functional or is_fair,
            "score": 80 if is_functional else 75 if is_fair else 15,
            "estimatedGrossValue": round(replacement_cost * 0.4 * qty),
            "estimatedCost": 0,
            "estimatedTransportCost": 150,
            "netRecoveryValue": round(replacement_cost * 0.4 * qty) - 150,
            "co2AvoidedKg": round(9.2 * qty, 1),
            "rationale": "High social utility when item is functional or needs only minor upkeep.",
        },
        {
            "pathway": "EXCHANGE",
            "label": "Peer / Trade-In Exchange",
            "feasible": is_functional or is_fair or is_repairable,
            "score": 72 if is_functional else 68 if is_fair else 45,
            "estimatedGrossValue": round(replacement_cost * 0.3 * qty),
            "estimatedCost": 0,
            "estimatedTransportCost": transport_std,
            "netRecoveryValue": round(replacement_cost * 0.3 * qty) - transport_std,
            "co2AvoidedKg": round(7.4 * qty, 1),
            "rationale": "Trade-in or neighbourhood swap offsets replacement cost.",
        },
        {
            "pathway": "REMANUFACTURE",
            "label": "Parts / Core Remanufacture",
            "feasible": is_repairable or is_severe,
            "score": 64 if is_severe else 60 if is_repairable else 30,
            "estimatedGrossValue": round(replacement_cost * 0.25 * qty),
            "estimatedCost": 500,
            "estimatedTransportCost": transport_heavy,
            "netRecoveryValue": round(replacement_cost * 0.25 * qty) - 500 - transport_heavy,
            "co2AvoidedKg": round(6.8 * qty, 1),
            "rationale": "Salvages working sub-assemblies and motors/housings for industrial reuse.",
        },
        {
            "pathway": "RECYCLE",
            "label": "Authorised Material Recycling",
            "feasible": (not has_critical_hazard) or ("E_WASTE" in hazards),
            "score": 88 if is_severe else 78 if has_critical_hazard else 52 if is_repairable else 35,
            "estimatedGrossValue": scrap_gross,
            "estimatedCost": 100,
            "estimatedTransportCost": transport_std,
            "netRecoveryValue": scrap_gross - 100 - transport_std,
            "co2AvoidedKg": round(4.5 * qty, 1),
            "rationale": f"Recovers raw materials ({', '.join(analysis.primaryMaterials)}) through certified recyclers.",
        },
        {
            "pathway": "RESPONSIBLE_DISPOSAL",
            "label": "Authorised Hazardous Disposal",
            "feasible": True,
            "score": 94 if (has_critical_hazard and is_severe) else 84 if has_critical_hazard else 18,
            "estimatedGrossValue": 0,
            "estimatedCost": 250,
            "estimatedTransportCost": transport_std,
            "netRecoveryValue": -450,
            "co2AvoidedKg": round(2.0 * qty, 1),
            "rationale": (
                f"Mandatory safe routing for {', '.join(hazards)} to prevent fire/contamination risk."
                if has_critical_hazard
                else "Last-resort compliant disposal when recovery is not feasible."
            ),
            **(
                {"safetyWarning": "Route only to an authorised hazardous/e-waste facility."}
                if has_critical_hazard
                else {}
            ),
        },
    ]

    sorted_pathways = sorted(candidates, key=lambda x: x["score"], reverse=True)
    top = sorted_pathways[0]

    verdict = "REPAIR_RECOMMENDED"
    if has_critical_hazard and is_severe:
        verdict = "HAZARD_DISPOSAL"
    elif top["pathway"] in ("REUSE", "RESELL", "DONATE"):
        verdict = "REUSE_DIRECTLY"
    elif top["pathway"] in ("RECYCLE", "RESPONSIBLE_DISPOSAL"):
        verdict = "REPLACE_OR_RECYCLE"

    return {
        "recommendedPathway": top["pathway"],
        "repairVsReplaceVerdict": verdict,
        "estimatedReplacementCost": replacement_cost * qty,
        "pathways": sorted_pathways,
        "explanation": f"{top['label']} ranked #1 (score {top['score']}/100): {top['rationale']}",
        "uncertaintyNote": (
            "Estimates carry moderate uncertainty until clarifying questions and physical inspection are confirmed."
            if analysis.overallConfidence < 0.75
            else "Estimates are based on visible condition and category benchmarks; local quotes may vary."
        ),
        "generatedAt": datetime.now(timezone.utc).isoformat(),
    }
