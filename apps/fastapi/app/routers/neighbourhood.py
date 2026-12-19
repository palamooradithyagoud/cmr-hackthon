from typing import Literal
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from ..db import new_id, store
from ..services.stakeholder_matcher import haversine_km

router = APIRouter(prefix="/api/neighbourhood", tags=["neighbourhood"])


class CreateIssueRequest(BaseModel):
    issueType: Literal["DUMPING", "OVERFLOW", "HAZARD", "UNCOLLECTED"] = "DUMPING"
    description: str = Field(min_length=4, max_length=1000)
    locationLabel: str = Field(min_length=2, max_length=160)
    lat: float = Field(default=17.4485, ge=-90, le=90)
    lng: float = Field(default=78.3908, ge=-180, le=180)


class CreateDemandRequest(BaseModel):
    businessName: str = Field(min_length=2, max_length=160)
    materialCategory: str = Field(min_length=2, max_length=100)
    quantityNeededKg: float = Field(gt=0)
    maxPricePerKg: float = Field(default=0, ge=0)
    locationLabel: str = Field(min_length=2, max_length=160)
    lat: float = Field(default=17.4485, ge=-90, le=90)
    lng: float = Field(default=78.3908, ge=-180, le=180)


def cluster_hotspots(issues: list) -> list:
    clusters = []
    for issue in issues:
        if issue["status"] == "RESOLVED":
            continue
        match = next(
            (c for c in clusters if haversine_km(c["lat"], c["lng"], issue["lat"], issue["lng"]) <= 2.5),
            None,
        )
        if match:
            match["issueCount"] += 1
            if issue["issueType"] not in match["issueTypes"]:
                match["issueTypes"].append(issue["issueType"])
        else:
            clusters.append(
                {
                    "clusterId": f"HS-{len(clusters) + 1}",
                    "locationLabel": issue["locationLabel"],
                    "lat": issue["lat"],
                    "lng": issue["lng"],
                    "issueCount": 1,
                    "issueTypes": [issue["issueType"]],
                }
            )
    clusters.sort(key=lambda c: c["issueCount"], reverse=True)
    return clusters


@router.get("/pulse")
def get_pulse():
    hotspots = cluster_hotspots(store.issues)
    return {
        "indicators": {
            "totalInvestigations": len(store.investigations),
            "verifiedRecoveries": sum(
                1 for inv in store.investigations.values() if inv.get("approvals")
            ),
            "openCivicIssues": sum(1 for i in store.issues if i["status"] != "RESOLVED"),
            "activeHotspots": len(hotspots),
            "activeBusinessDemands": len(store.demands),
        },
        "hotspots": hotspots,
        "issues": store.issues,
        "demands": store.demands,
        "stakeholders": store.stakeholders,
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
    store.issues.insert(0, issue)
    return {"issue": issue}


@router.patch("/issues/{issue_id}/resolve")
def resolve_issue(issue_id: str):
    issue = next((i for i in store.issues if i["id"] == issue_id), None)
    if not issue:
        raise HTTPException(status_code=404, detail="Civic issue not found")
    issue["status"] = "RESOLVED"
    return {"issue": issue}


@router.post("/demands", status_code=201)
def create_demand(payload: CreateDemandRequest):
    demand = {
        "id": new_id("dem_"),
        "businessName": payload.businessName.strip(),
        "materialCategory": payload.materialCategory.strip(),
        "quantityNeededKg": payload.quantityNeededKg,
        "maxPricePerKg": payload.maxPricePerKg,
        "locationLabel": payload.locationLabel.strip(),
        "lat": payload.lat,
        "lng": payload.lng,
        "active": True,
    }
    store.demands.insert(0, demand)
    return {"demand": demand}
