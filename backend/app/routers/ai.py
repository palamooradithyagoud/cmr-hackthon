from typing import List, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.ai_engine import (
    ai_store,
    analyze_resource_multimodal,
    haversine_km,
    new_id,
    now_iso,
    run_multi_agent_pipeline,
    transcribe_audio,
)

router = APIRouter(prefix="/api/ai", tags=["ai"])


class MediaAttachment(BaseModel):
    filename: str
    mimeType: str
    base64Data: str


class CreateInvestigationRequest(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    quantity: Optional[int] = Field(default=1, ge=1)
    media: List[MediaAttachment] = Field(default_factory=list)


class ClarifyAnswer(BaseModel):
    question: str
    answer: str


class ClarifyRequest(BaseModel):
    answers: List[ClarifyAnswer] = Field(min_length=1)


class ApproveActionRequest(BaseModel):
    actionType: str
    label: Optional[str] = None


class CreateIssueRequest(BaseModel):
    issueType: Literal["DUMPING", "OVERFLOW", "HAZARD", "UNCOLLECTED"] = "DUMPING"
    description: str = Field(min_length=4, max_length=1000)
    locationLabel: str = Field(min_length=2, max_length=160)
    lat: float = Field(default=17.4485, ge=-90, le=90)
    lng: float = Field(default=78.3908, ge=-180, le=180)


def _strip_data_url(b64_or_data_url: str) -> str:
    if "," in b64_or_data_url and b64_or_data_url.startswith("data:"):
        return b64_or_data_url.split(",", 1)[1]
    return b64_or_data_url


@router.get("/investigations")
def list_investigations():
    invs = list(ai_store.investigations.values())
    invs.sort(key=lambda x: x["createdAt"], reverse=True)
    return {"investigations": invs[:30]}


@router.get("/investigations/{inv_id}")
def get_investigation(inv_id: str):
    inv = ai_store.investigations.get(inv_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return {"investigation": inv}


@router.post("/investigations", status_code=201)
async def create_investigation(payload: CreateInvestigationRequest):
    if not (payload.description and payload.description.strip()) and not payload.media:
        raise HTTPException(
            status_code=400,
            detail="Please provide a photo, voice note, or description.",
        )

    images: List[tuple[str, str]] = []
    audio_files: List[tuple[str, str]] = []
    media_previews: List[str] = []

    for m in payload.media:
        raw_b64 = _strip_data_url(m.base64Data)
        if m.mimeType.startswith("image/"):
            images.append((m.mimeType, raw_b64))
            media_previews.append(m.base64Data)
        elif m.mimeType.startswith("audio/"):
            audio_files.append((m.mimeType, raw_b64))

    transcripts: List[str] = []
    for mime, raw_b64 in audio_files:
        transcripts.append(await transcribe_audio(raw_b64, mime))
    combined_transcript = " ".join(transcripts).strip() or None

    analysis, provider, duration_ms = await analyze_resource_multimodal(
        title=payload.title.strip() if payload.title else None,
        description=payload.description.strip() if payload.description else None,
        transcript=combined_transcript,
        images=images,
    )

    primary_obj = analysis.objects[0]
    derived_title = (payload.title or "").strip() or primary_obj.name or "Scanned Resource"
    now = now_iso()
    inv_id = new_id("inv_")
    item_id = new_id("itm_")

    if not analysis.isMarketplaceItem:
        reply_text = (
            analysis.friendlyReply
            or analysis.summary
            or "Please share a physical item or scrap material to inspect."
        )
        item = {
            "id": item_id,
            "title": "ANGADI AI",
            "category": None,
            "materialsJson": [],
            "conditionGrade": "UNKNOWN",
            "quantity": 1,
            "hazardsJson": ["NONE"],
            "mediaUrls": media_previews,
        }
        investigation = {
            "id": inv_id,
            "itemId": item_id,
            "state": "CONVERSATION",
            "inputType": analysis.inputType,
            "friendlyReply": reply_text,
            "visionFactsJson": {
                "summary": reply_text,
                "objects": [],
                "primaryMaterials": [],
                "conditionGrade": "UNKNOWN",
                "conditionRationale": reply_text,
                "detectedFacts": [],
                "hazardFlags": ["NONE"],
                "safetyNotice": None,
                "transcript": combined_transcript,
                "researchReport": None,
                "matchedStakeholders": [],
                "proposedActions": [],
            },
            "assumptionsJson": [],
            "clarifyingQuestions": [],
            "decisionRankingJson": None,
            "recommendedPathway": None,
            "confidenceScore": analysis.overallConfidence,
            "createdAt": now,
            "updatedAt": now,
            "item": item,
            "agentRuns": [
                {
                    "id": new_id("run_"),
                    "stepName": "INTENT_GUARD",
                    "status": "SUCCEEDED",
                    "outputJson": {"provider": provider, "inputType": analysis.inputType},
                    "durationMs": duration_ms,
                }
            ],
            "approvals": [],
        }
        ai_store.investigations[inv_id] = investigation
        return {"investigation": investigation}

    pipeline = await run_multi_agent_pipeline(analysis, derived_title)

    has_followups = len(analysis.clarifyingQuestions) > 0
    next_state = "CLARIFYING" if has_followups else "AWAITING_APPROVAL"

    item = {
        "id": item_id,
        "title": derived_title,
        "category": primary_obj.category,
        "materialsJson": analysis.primaryMaterials,
        "conditionGrade": analysis.conditionGrade,
        "quantity": payload.quantity or primary_obj.estimatedQuantity or 1,
        "hazardsJson": analysis.hazardFlags,
        "mediaUrls": media_previews,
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
            "outputJson": {
                "provider": provider,
                "conditionGrade": analysis.conditionGrade,
                "confidence": analysis.overallConfidence,
            },
            "durationMs": duration_ms,
        }
    ] + [{**s, "id": new_id("run_")} for s in pipeline["agentSteps"]]

    investigation = {
        "id": inv_id,
        "itemId": item_id,
        "state": next_state,
        "visionFactsJson": vision_facts,
        "assumptionsJson": analysis.assumptionsAndEstimates,
        "clarifyingQuestions": analysis.clarifyingQuestions,
        "decisionRankingJson": pipeline["decisionRanking"],
        "recommendedPathway": pipeline["decisionRanking"]["recommendedPathway"],
        "confidenceScore": analysis.overallConfidence,
        "createdAt": now,
        "updatedAt": now,
        "item": item,
        "agentRuns": runs,
        "approvals": [],
    }
    ai_store.investigations[inv_id] = investigation
    return {"investigation": investigation}


@router.post("/investigations/{inv_id}/clarify")
async def clarify_investigation(inv_id: str, payload: ClarifyRequest):
    inv = ai_store.investigations.get(inv_id)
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
                "category": item["category"] or "Electronics",
                "estimatedQuantity": item["quantity"],
                "materials": item["materialsJson"] or ["Mixed Material"],
                "visibleDamage": [],
                "confidence": inv["confidenceScore"] or 0.78,
            }
        ],
        "primaryMaterials": facts.get("primaryMaterials") or ["Mixed Material"],
        "conditionGrade": facts.get("conditionGrade") or "FAIR",
        "conditionRationale": facts.get("conditionRationale") or "Initial assessment",
        "detectedFacts": facts.get("detectedFacts") or ["User-submitted item"],
        "assumptionsAndEstimates": inv["assumptionsJson"] or [],
        "hazardFlags": facts.get("hazardFlags") or ["NONE"],
        "safetyNotice": facts.get("safetyNotice"),
        "clarifyingQuestions": inv["clarifyingQuestions"] or [],
        "overallConfidence": inv["confidenceScore"] or 0.78,
    }

    analysis, provider, duration_ms = await analyze_resource_multimodal(
        title=item["title"],
        previous_analysis=prev_analysis,
        clarifications=[a.model_dump() for a in payload.answers],
    )
    analysis.clarifyingQuestions = []

    pipeline = await run_multi_agent_pipeline(
        analysis,
        item["title"],
        facts.get("researchReport"),
    )
    now = now_iso()

    item["materialsJson"] = analysis.primaryMaterials
    item["conditionGrade"] = analysis.conditionGrade
    item["hazardsJson"] = analysis.hazardFlags

    inv["state"] = "AWAITING_APPROVAL"
    inv["visionFactsJson"] = {
        **facts,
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
    inv["clarifyingQuestions"] = []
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
                "outputJson": {"provider": provider, "conditionGrade": analysis.conditionGrade},
                "durationMs": duration_ms,
            }
        ]
        + [{**s, "id": new_id("run_")} for s in pipeline["agentSteps"]]
    )
    return {"investigation": inv}


@router.post("/investigations/{inv_id}/approve")
def approve_action(inv_id: str, payload: ApproveActionRequest):
    inv = ai_store.investigations.get(inv_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")

    now = now_iso()
    approval = {
        "id": new_id("apr_"),
        "actionType": payload.actionType,
        "payloadJson": {"label": payload.label},
        "status": "APPROVED",
        "createdAt": now,
    }
    inv["approvals"].insert(0, approval)
    inv["state"] = "EXECUTING"
    inv["updatedAt"] = now
    return {"approval": approval, "investigation": inv}


@router.get("/pulse")
def get_pulse():
    clusters = []
    for issue in ai_store.issues:
        if issue["status"] == "RESOLVED":
            continue
        match = next(
            (
                c
                for c in clusters
                if haversine_km(c["lat"], c["lng"], issue["lat"], issue["lng"]) <= 2.5
            ),
            None,
        )
        if match:
            match["issueCount"] += 1
        else:
            clusters.append(
                {
                    "clusterId": f"HS-{len(clusters) + 1}",
                    "locationLabel": issue["locationLabel"],
                    "lat": issue["lat"],
                    "lng": issue["lng"],
                    "issueCount": 1,
                }
            )
    return {
        "indicators": {
            "totalInvestigations": len(ai_store.investigations),
            "verifiedRecoveries": sum(
                1 for inv in ai_store.investigations.values() if inv.get("approvals")
            ),
            "openCivicIssues": sum(
                1 for i in ai_store.issues if i["status"] != "RESOLVED"
            ),
            "activeHotspots": len(clusters),
            "activeBusinessDemands": len(ai_store.demands),
        },
        "issues": ai_store.issues,
        "demands": ai_store.demands,
        "stakeholders": ai_store.stakeholders,
    }


@router.post("/issues", status_code=201)
def create_issue(payload: CreateIssueRequest):
    issue = {
        "id": new_id("iss_"),
        "issueType": payload.issueType,
        "description": payload.description.strip(),
        "locationLabel": payload.locationLabel.strip(),
        "lat": payload.lat,
        "lng": payload.lng,
        "status": "OPEN",
    }
    ai_store.issues.insert(0, issue)
    return {"issue": issue}


@router.patch("/issues/{issue_id}/resolve")
def resolve_issue(issue_id: str):
    issue = next((i for i in ai_store.issues if i["id"] == issue_id), None)
    if not issue:
        raise HTTPException(status_code=404, detail="Issue not found")
    issue["status"] = "RESOLVED"
    return {"issue": issue}
