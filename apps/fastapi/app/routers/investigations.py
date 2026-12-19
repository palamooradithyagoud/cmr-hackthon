import base64
from pathlib import Path
from typing import List, Tuple
from fastapi import APIRouter, HTTPException
from ..db import new_id, now_iso, store
from ..schemas import ApproveActionRequest, ClarifyRequest, CreateInvestigationRequest
from ..services.multimodal import analyze_resource_multimodal, transcribe_audio
from ..services.orchestrator import run_multi_agent_pipeline
from ..services.storage import get_upload_dir, save_base64_media

router = APIRouter(prefix="/api/investigations", tags=["investigations"])


@router.get("")
def list_investigations():
    invs = list(store.investigations.values())
    invs.sort(key=lambda x: x["createdAt"], reverse=True)
    return {"investigations": invs[:50]}


@router.get("/{inv_id}")
def get_investigation(inv_id: str):
    inv = store.investigations.get(inv_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return {"investigation": inv}


@router.post("", status_code=201)
async def create_investigation(payload: CreateInvestigationRequest):
    if not (payload.description and payload.description.strip()) and not payload.media:
        raise HTTPException(status_code=400, detail="Please provide a photo, voice recording, or text description.")

    saved_files = [save_base64_media(m.mimeType, m.base64Data) for m in payload.media]
    images = [(f.mime_type, f.raw_base64) for f in saved_files if f.mime_type.startswith("image/")]
    audio_files = [f for f in saved_files if f.mime_type.startswith("audio/")]

    transcripts: List[str] = []
    for a in audio_files:
        transcripts.append(await transcribe_audio(a.raw_base64, a.mime_type))
    combined_transcript = " ".join(transcripts).strip() or None

    analysis, provider, duration_ms = await analyze_resource_multimodal(
        title=payload.title.strip() if payload.title else None,
        description=payload.description.strip() if payload.description else None,
        transcript=combined_transcript,
        images=images,
    )

    primary_obj = analysis.objects[0]
    derived_title = (payload.title or "").strip() or primary_obj.name or "Scanned Resource"
    has_followups = len(analysis.clarifyingQuestions) > 0

    if has_followups:
        hazards = [h for h in analysis.hazardFlags if h != "NONE"]
        safety_assessment = {
            "hazards": hazards or ["NONE"],
            "requiresAuthorisedFacility": any(
                h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "E_WASTE", "PRESSURIZED")
            ),
            "diyRepairAllowed": not any(
                h in hazards for h in ("LITHIUM_BATTERY", "CHEMICAL", "PRESSURIZED")
            ),
            "advisory": analysis.safetyNotice or "No critical hazards detected from visible inspection.",
        }
        pipeline = {
            "decisionRanking": None,
            "researchReport": None,
            "matchedStakeholders": [],
            "safetyAssessment": safety_assessment,
            "proposedActions": [],
            "agentSteps": [
                {
                    "stepName": "SAFETY_DIAGNOSTIC_AGENT",
                    "status": "SUCCEEDED",
                    "inputJson": {"conditionGrade": analysis.conditionGrade},
                    "outputJson": safety_assessment,
                    "durationMs": 1,
                }
            ],
        }
    else:
        pipeline = await run_multi_agent_pipeline(analysis, derived_title)

    now = now_iso()
    item_id = new_id("itm_")
    inv_id = new_id("inv_")
    next_state = "CLARIFYING" if has_followups else "AWAITING_APPROVAL"

    item = {
        "id": item_id,
        "userId": "guest",
        "title": derived_title,
        "category": primary_obj.category,
        "materialsJson": analysis.primaryMaterials,
        "conditionGrade": analysis.conditionGrade,
        "quantity": payload.quantity or primary_obj.estimatedQuantity or 1,
        "hazardsJson": analysis.hazardFlags,
        "mediaUrls": [f.url for f in saved_files],
        "status": "ACTIVE",
        "createdAt": now,
    }

    vision_facts = {
        "summary": analysis.summary,
        "objects": [o.model_dump() for o in analysis.objects],
        "primaryMaterials": analysis.primaryMaterials,
        "conditionGrade": analysis.conditionGrade,
        "conditionRationale": analysis.conditionRationale,
        "detectedFacts": analysis.detectedFacts,
        "hazardFlags": analysis.hazardFlags,
        "safetyNotice": analysis.safetyNotice,
        "transcript": combined_transcript,
        "safetyAssessment": pipeline["safetyAssessment"],
        "researchReport": pipeline["researchReport"],
        "matchedStakeholders": pipeline["matchedStakeholders"],
        "proposedActions": pipeline["proposedActions"],
    }

    runs = [
        {
            "id": new_id("run_"),
            "stepName": "VISION_INTAKE_AGENT",
            "status": "SUCCEEDED",
            "inputJson": {"hasDescription": bool(payload.description), "imageCount": len(images), "audioCount": len(audio_files)},
            "outputJson": {"provider": provider, "conditionGrade": analysis.conditionGrade, "objectCount": len(analysis.objects), "confidence": analysis.overallConfidence},
            "citationsJson": None,
            "durationMs": duration_ms,
            "createdAt": now,
        }
    ] + [{**s, "id": new_id("run_"), "createdAt": now} for s in pipeline["agentSteps"]]

    investigation = {
        "id": inv_id,
        "itemId": item_id,
        "userId": "guest",
        "state": next_state,
        "visionFactsJson": vision_facts,
        "assumptionsJson": analysis.assumptionsAndEstimates,
        "clarifyingQuestions": analysis.clarifyingQuestions,
        "decisionRankingJson": pipeline["decisionRanking"],
        "recommendedPathway": (
            pipeline["decisionRanking"]["recommendedPathway"]
            if pipeline["decisionRanking"]
            else None
        ),
        "confidenceScore": analysis.overallConfidence,
        "createdAt": now,
        "updatedAt": now,
        "item": item,
        "agentRuns": runs,
        "approvals": [],
    }
    store.investigations[inv_id] = investigation
    return {"investigation": investigation}


@router.post("/{inv_id}/clarify")
async def clarify_investigation(inv_id: str, payload: ClarifyRequest):
    inv = store.investigations.get(inv_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")

    facts = inv["visionFactsJson"] or {}
    item = inv["item"]

    prev_analysis = {
        "summary": facts.get("summary") or item["title"],
        "objects": facts.get("objects")
        or [
            {
                "name": item["title"],
                "category": item["category"] or "General",
                "estimatedQuantity": item["quantity"],
                "materials": item["materialsJson"] or ["Unknown"],
                "visibleDamage": [],
                "confidence": inv["confidenceScore"] or 0.6,
            }
        ],
        "primaryMaterials": facts.get("primaryMaterials") or ["Unknown"],
        "conditionGrade": facts.get("conditionGrade") or "UNKNOWN",
        "conditionRationale": facts.get("conditionRationale") or "Initial assessment",
        "detectedFacts": facts.get("detectedFacts") or ["User-submitted item"],
        "assumptionsAndEstimates": inv["assumptionsJson"] or [],
        "hazardFlags": facts.get("hazardFlags") or ["NONE"],
        "safetyNotice": facts.get("safetyNotice"),
        "clarifyingQuestions": inv["clarifyingQuestions"] or [],
        "overallConfidence": inv["confidenceScore"] or 0.6,
    }

    upload_dir = get_upload_dir()
    mime_map = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif"}
    images: List[Tuple[str, str]] = []
    for url in item.get("mediaUrls") or []:
        fn = Path(url).name
        mime = mime_map.get(Path(fn).suffix.lower())
        if mime and (upload_dir / fn).exists():
            images.append((mime, base64.b64encode((upload_dir / fn).read_bytes()).decode("ascii")))

    analysis, provider, duration_ms = await analyze_resource_multimodal(
        title=item["title"],
        images=images,
        previous_analysis=prev_analysis,
        clarifications=payload.answers,
    )

    existing_research = facts.get("researchReport")
    pipeline = await run_multi_agent_pipeline(analysis, item["title"], existing_research)
    now = now_iso()
    # After user answers follow-up questions, deliver full refined recommendations
    analysis.clarifyingQuestions = []
    next_state = "AWAITING_APPROVAL"

    item["materialsJson"] = analysis.primaryMaterials
    item["conditionGrade"] = analysis.conditionGrade
    item["hazardsJson"] = analysis.hazardFlags

    inv["state"] = next_state
    inv["visionFactsJson"] = {
        "summary": analysis.summary,
        "objects": [o.model_dump() for o in analysis.objects],
        "primaryMaterials": analysis.primaryMaterials,
        "conditionGrade": analysis.conditionGrade,
        "conditionRationale": analysis.conditionRationale,
        "detectedFacts": analysis.detectedFacts,
        "hazardFlags": analysis.hazardFlags,
        "safetyNotice": analysis.safetyNotice,
        "safetyAssessment": pipeline["safetyAssessment"],
        "researchReport": pipeline["researchReport"],
        "matchedStakeholders": pipeline["matchedStakeholders"],
        "proposedActions": pipeline["proposedActions"],
    }
    inv["assumptionsJson"] = analysis.assumptionsAndEstimates
    inv["clarifyingQuestions"] = analysis.clarifyingQuestions
    inv["decisionRankingJson"] = pipeline["decisionRanking"]
    inv["recommendedPathway"] = pipeline["decisionRanking"]["recommendedPathway"]
    inv["confidenceScore"] = analysis.overallConfidence
    inv["updatedAt"] = now
    inv["agentRuns"].extend(
        [
            {
                "id": new_id("run_"),
                "stepName": "CLARIFICATION_REFINEMENT",
                "status": "SUCCEEDED",
                "inputJson": {"answers": [a.model_dump() for a in payload.answers]},
                "outputJson": {"provider": provider, "conditionGrade": analysis.conditionGrade, "confidence": analysis.overallConfidence},
                "citationsJson": None,
                "durationMs": duration_ms,
                "createdAt": now,
            }
        ]
        + [{**s, "id": new_id("run_"), "createdAt": now} for s in pipeline["agentSteps"]]
    )
    return {"investigation": inv}


@router.post("/{inv_id}/approve")
def approve_action(inv_id: str, payload: ApproveActionRequest):
    inv = store.investigations.get(inv_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")

    now = now_iso()
    approval = {
        "id": new_id("apr_"),
        "actionType": payload.actionType,
        "payloadJson": {"label": payload.label, "recommendedPathway": inv["recommendedPathway"]},
        "status": "APPROVED",
        "decidedAt": now,
        "createdAt": now,
    }
    inv["approvals"].insert(0, approval)
    inv["state"] = "EXECUTING"
    inv["updatedAt"] = now
    inv["agentRuns"].append(
        {
            "id": new_id("run_"),
            "stepName": "USER_APPROVAL_RECORDED",
            "status": "SUCCEEDED",
            "inputJson": {"actionType": payload.actionType},
            "outputJson": {"approvalId": approval["id"], "status": "APPROVED"},
            "citationsJson": None,
            "durationMs": 1,
            "createdAt": now,
        }
    )
    return {"approval": approval, "investigation": inv}
