"""Basic tests for the VOXARE FastAPI health endpoint."""

from fastapi.testclient import TestClient

from backend.config import settings
from backend.main import app


client = TestClient(app)


def test_health_endpoint_returns_ok() -> None:
    """GET /health should return HTTP 200 and expected service metadata."""
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "environment": settings.environment,
    }
