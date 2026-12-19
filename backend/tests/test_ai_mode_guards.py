import base64
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.ai_engine import DetectedObject, MultimodalAnalysis


def test_ai_mode_handles_greetings_farewells_and_random_text():
    with TestClient(app) as client:
        for text, expected_type in [
            ("hi", "GREETING"),
            ("Hello!", "GREETING"),
            ("bye", "FAREWELL"),
            ("thanks", "GREETING"),
            ("asdf", "IRRELEVANT_TEXT"),
            ("12345", "IRRELEVANT_TEXT"),
        ]:
            res = client.post("/api/ai/investigations", json={"description": text, "media": []})
            assert res.status_code == 201, res.text
            inv = res.json()["investigation"]
            assert inv["state"] == "CONVERSATION"
            assert inv["inputType"] == expected_type
            assert inv["friendlyReply"]
            assert inv["decisionRankingJson"] is None


def test_ai_mode_handles_random_non_item_image_gracefully():
    fake_img_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32).decode("ascii")
    non_item_result = (
        MultimodalAnalysis(
            isMarketplaceItem=False,
            inputType="IRRELEVANT_IMAGE",
            friendlyReply="This looks like a random meme or selfie, not a physical product or scrap material.",
            summary="Image does not show a marketplace item.",
            objects=[
                DetectedObject(
                    name="Unrelated Image",
                    category="Electronics",
                    estimatedQuantity=1,
                    materials=["None"],
                )
            ],
            primaryMaterials=["None"],
            conditionGrade="UNKNOWN",
            conditionRationale="Not a physical item",
            detectedFacts=[],
        ),
        "gemini:test",
        42,
    )

    with TestClient(app) as client:
        with patch(
            "app.routers.ai.analyze_resource_multimodal",
            new=AsyncMock(return_value=non_item_result),
        ):
            res = client.post(
                "/api/ai/investigations",
                json={
                    "media": [
                        {
                            "filename": "random.png",
                            "mimeType": "image/png",
                            "base64Data": f"data:image/png;base64,{fake_img_b64}",
                        }
                    ]
                },
            )
        assert res.status_code == 201, res.text
        inv = res.json()["investigation"]
        assert inv["state"] == "CONVERSATION"
        assert inv["inputType"] == "IRRELEVANT_IMAGE"
        assert "random meme" in inv["friendlyReply"]


def test_ai_mode_real_item_still_runs_full_pipeline():
    with TestClient(app) as client:
        with patch("app.services.ai_engine.settings.gemini_api_key", ""), patch(
            "app.services.ai_engine.settings.groq_api_key", ""
        ), patch("app.services.ai_engine.settings.nvidia_api_key", ""):
            res = client.post(
                "/api/ai/investigations",
                json={"description": "Broken ceiling fan motor hums", "media": []},
            )
        assert res.status_code == 201, res.text
        inv = res.json()["investigation"]
        assert inv["state"] in ("CLARIFYING", "AWAITING_APPROVAL")
        assert inv["decisionRankingJson"] is not None
        assert inv["item"]["category"] == "Electronics"
