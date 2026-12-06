from fastapi.testclient import TestClient

from services.processor.app.main import app

client = TestClient(app)


def test_recommendations_personalize_and_exclude_watched():
    response = client.post(
        "/v1/recommendations",
        json={
            "history": [{"content_id": "watched", "category": "Sci-Fi", "tags": ["space"], "position_sec": 900}],
            "candidates": [
                {"content_id": "watched", "category": "Sci-Fi", "tags": ["space"]},
                {"content_id": "next", "category": "Sci-Fi", "tags": ["space"]},
                {"content_id": "other", "category": "Drama", "tags": []},
            ],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["recommendations"][0]["content_id"] == "next"
    assert all(item["content_id"] != "watched" for item in body["recommendations"])
    assert body["strategy"] == "viewing_history"


def test_recommendations_have_new_user_fallback_and_validate_limits():
    response = client.post(
        "/v1/recommendations",
        json={"history": [], "candidates": [{"content_id": "one", "category": "Drama"}]},
    )
    assert response.status_code == 200
    assert response.json()["strategy"] == "editorial_fallback"
    invalid = client.post("/v1/recommendations", json={"history": [], "candidates": [], "limit": 100})
    assert invalid.status_code == 422


def test_processing_rejects_unsafe_and_missing_media():
    unsafe = client.post("/v1/process", json={"asset_id": "asset_1", "storage_key": "../secret.mp4"})
    assert unsafe.status_code == 422
    missing = client.post("/v1/process", json={"asset_id": "asset_1", "storage_key": "missing.mp4"})
    assert missing.status_code == 404
