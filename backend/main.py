"""FastAPI entry point for the VOXARE backend."""

from fastapi import FastAPI
from pydantic import BaseModel

from backend.config import settings


class HealthResponse(BaseModel):
    """Schema returned by the service health check endpoint."""

    status: str
    service: str
    version: str
    environment: str


app = FastAPI(
    title=settings.app_name,
    description=settings.app_description,
    version=settings.app_version,
)


@app.get("/health", response_model=HealthResponse, tags=["system"])
def health_check() -> HealthResponse:
    """Return basic service status to confirm the backend is running."""
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.environment,
    )
