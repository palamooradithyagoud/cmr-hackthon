import time
from typing import Optional
from ..schemas import MultimodalAnalysis
from .decision_engine import evaluate_circular_pathways
from .research import run_research_and_diagnostics
from .stakeholder_matcher import match_local_stakeholders


async def run_multi_agent_pipeline(
    analysis: MultimodalAnalysis,
    item_title: str = "Scanned Resource",
    existing_research_report: Optional[dict] = None,
) -> dict:
    agent_steps = []

    # 1. Safety & Diagnostic Agent
    t0 = time.monotonic()
    hazards = [h for h in analysis.hazardFlags if h != "NONE"]
    requires_facility = any(
        h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "E_WASTE", "PRESSURIZED")
    )
    diy_allowed = not any(h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "PRESSURIZED"))

    safety_assessment = {
        "hazards": hazards or ["NONE"],
        "requiresAuthorisedFacility": requires_facility,
        "diyRepairAllowed": diy_allowed,
        "advisory": analysis.safetyNotice
        or (
            f"Regulated materials detected ({', '.join(hazards)}). Use certified handling."
            if requires_facility
            else "No critical hazards detected from visible inspection."
        ),
    }
    agent_steps.append(
        {
            "stepName": "SAFETY_DIAGNOSTIC_AGENT",
            "status": "SUCCEEDED",
            "inputJson": {"conditionGrade": analysis.conditionGrade, "hazardFlags": analysis.hazardFlags},
            "outputJson": safety_assessment,
            "durationMs": max(1, round((time.monotonic() - t0) * 1000)),
        }
    )

    # 2. Research & Market Agent
    t1 = time.monotonic()
    research_report = existing_research_report
    if research_report is not None:
        agent_steps.append(
            {
                "stepName": "RESEARCH_MARKET_AGENT",
                "status": "SUCCEEDED",
                "inputJson": {"itemTitle": item_title, "reused": True},
                "outputJson": {
                    "provider": research_report.get("provider"),
                    "groundingUsed": research_report.get("groundingUsed"),
                },
                "citationsJson": research_report.get("citations"),
                "durationMs": 1,
            }
        )
    else:
        try:
            research_report, dur = await run_research_and_diagnostics(analysis, item_title)
            agent_steps.append(
                {
                    "stepName": "RESEARCH_MARKET_AGENT",
                    "status": "SUCCEEDED",
                    "inputJson": {"itemTitle": item_title},
                    "outputJson": {
                        "provider": research_report.get("provider"),
                        "groundingUsed": research_report.get("groundingUsed"),
                        "citationCount": len(research_report.get("citations") or []),
                    },
                    "citationsJson": research_report.get("citations"),
                    "durationMs": dur,
                }
            )
        except Exception as e:
            agent_steps.append(
                {
                    "stepName": "RESEARCH_MARKET_AGENT",
                    "status": "FAILED",
                    "inputJson": {"itemTitle": item_title},
                    "outputJson": {"error": str(e)},
                    "durationMs": max(1, round((time.monotonic() - t1) * 1000)),
                }
            )

    # 3. Circular Decision Agent
    t2 = time.monotonic()
    decision_ranking = evaluate_circular_pathways(analysis)
    top = decision_ranking["recommendedPathway"]
    agent_steps.append(
        {
            "stepName": "CIRCULAR_DECISION_AGENT",
            "status": "SUCCEEDED",
            "inputJson": {"conditionGrade": analysis.conditionGrade, "materials": analysis.primaryMaterials},
            "outputJson": {
                "recommendedPathway": top,
                "verdict": decision_ranking["repairVsReplaceVerdict"],
                "topScore": decision_ranking["pathways"][0]["score"],
            },
            "durationMs": max(1, round((time.monotonic() - t2) * 1000)),
        }
    )

    # 4. Stakeholder Matching Agent
    t3 = time.monotonic()
    matched_stakeholders = match_local_stakeholders(analysis, top)
    agent_steps.append(
        {
            "stepName": "STAKEHOLDER_MATCHING_AGENT",
            "status": "SUCCEEDED",
            "inputJson": {"recommendedPathway": top},
            "outputJson": {
                "matchCount": len(matched_stakeholders),
                "topMatch": matched_stakeholders[0]["orgName"] if matched_stakeholders else None,
            },
            "durationMs": max(1, round((time.monotonic() - t3) * 1000)),
        }
    )

    # 5. Action Orchestration Agent
    t4 = time.monotonic()
    proposed_actions = []
    if top in ("REPAIR", "REFURBISH"):
        proposed_actions.append(
            {
                "actionType": "SCHEDULE_REPAIR",
                "label": "Find & Request Local Repair Quote",
                "description": "Draft a repair request for qualified local technicians (requires your approval).",
                "requiresApproval": True,
            }
        )
    if top in ("RESELL", "REUSE", "EXCHANGE"):
        proposed_actions.append(
            {
                "actionType": "CREATE_LISTING",
                "label": "Draft Circular Marketplace Listing",
                "description": "Prepare a local resale/exchange listing with suggested reserve value.",
                "requiresApproval": True,
            }
        )
    if top == "DONATE":
        proposed_actions.append(
            {
                "actionType": "DONATE",
                "label": "Match with Local NGO / Community",
                "description": "Prepare a donation handoff request for verified community organisations.",
                "requiresApproval": True,
            }
        )
    proposed_actions.append(
        {
            "actionType": "SCHEDULE_COLLECTION",
            "label": (
                "Schedule Authorised Recycler Pickup"
                if top in ("RESPONSIBLE_DISPOSAL", "RECYCLE")
                else "Schedule Fallback Recycler Collection"
            ),
            "description": "Arrange pickup with a verified collector/recycler.",
            "requiresApproval": True,
        }
    )
    agent_steps.append(
        {
            "stepName": "ACTION_ORCHESTRATION_AGENT",
            "status": "SUCCEEDED",
            "inputJson": {"recommendedPathway": top},
            "outputJson": {"proposedActionCount": len(proposed_actions)},
            "durationMs": max(1, round((time.monotonic() - t4) * 1000)),
        }
    )

    return {
        "decisionRanking": decision_ranking,
        "researchReport": research_report,
        "matchedStakeholders": matched_stakeholders,
        "safetyAssessment": safety_assessment,
        "proposedActions": proposed_actions,
        "agentSteps": agent_steps,
    }
