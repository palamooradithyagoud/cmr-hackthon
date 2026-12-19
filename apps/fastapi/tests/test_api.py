from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_reports_fastapi_and_connected_db():
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["agent"] == "Chitti"
    assert body["backend"] == "FastAPI"
    assert body["storage"] == "in-memory"


def test_marketplace_and_neighbourhood_endpoints():
    st = client.get("/api/marketplace/stakeholders")
    assert st.status_code == 200
    assert len(st.json()["stakeholders"]) >= 1

    pulse = client.get("/api/neighbourhood/pulse")
    assert pulse.status_code == 200
    assert "indicators" in pulse.json()


def test_investigation_pipeline_and_approval():
    res = client.post(
        "/api/investigations",
        json={"description": "Broken aluminum ceiling fan, one blade bent, motor hums."},
    )
    assert res.status_code == 201
    inv = res.json()["investigation"]

    # Stage 1: If follow-up questions exist, Chitti asks them first before full recommendations
    if inv["clarifyingQuestions"]:
        assert len(inv["clarifyingQuestions"]) < 5
        assert inv["state"] == "CLARIFYING"
        assert inv["decisionRankingJson"] is None

        clarify = client.post(
            f"/api/investigations/{inv['id']}/clarify",
            json={
                "answers": [
                    {"question": q, "answer": "Yes"} for q in inv["clarifyingQuestions"]
                ]
            },
        )
        assert clarify.status_code == 200
        inv = clarify.json()["investigation"]

    assert inv["state"] == "AWAITING_APPROVAL"
    assert inv["recommendedPathway"]
    assert inv["decisionRankingJson"]["estimatedReplacementCost"] > 0
    assert len(inv["visionFactsJson"]["matchedStakeholders"]) > 0

    approve = client.post(
        f"/api/investigations/{inv['id']}/approve",
        json={"actionType": "SCHEDULE_REPAIR", "label": "Find & Request Local Repair Quote"},
    )
    assert approve.status_code == 200
    assert approve.json()["approval"]["status"] == "APPROVED"
    assert approve.json()["investigation"]["state"] == "EXECUTING"
