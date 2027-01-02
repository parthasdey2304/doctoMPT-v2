import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("API_SECRET_KEY", "test-api-secret-key-m1")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-m1-32-bytes-minimum-key")

from app.core.config import settings
from app.core.security import ActorContext, sign_actor_token
from app.main import app


def test_api_smoke_with_test_client():
    settings.APP_ENV = "test"
    settings.API_SECRET_KEY = "test-api-secret-key-m1"
    settings.JWT_SECRET = "test-jwt-secret-m1-32-bytes-minimum-key"

    client = TestClient(app)
    health_res = client.get("/health")
    assert health_res.status_code == 200
    assert health_res.json()["status"] == "online"

    actor = ActorContext(user_id="pat-smoke-1", role="patient", patient_id="pat-smoke-1")
    headers = {
        "X-API-Key": settings.API_SECRET_KEY,
        "Authorization": f"Bearer {sign_actor_token(actor)}",
    }

    save_res = client.post(
        "/api/records",
        headers=headers,
        json={
            "patientId": "pat-smoke-1",
            "patientName": "Rajesh Kumar",
            "age": 42,
            "transcript": [
                {"id": "1", "role": "patient", "text": "Persistent dry cough", "timestamp": "10:00"}
            ],
        },
    )
    assert save_res.status_code == 200
    assert save_res.json()["status"] == "success"

    list_res = client.get("/api/records", headers=headers)
    assert list_res.status_code == 200
    assert list_res.json()["count"] >= 1
