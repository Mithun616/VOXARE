"""Central configuration for the VOXARE backend."""

from dataclasses import dataclass
from pathlib import Path
import os


# Resolve the VOXARE project root directory (parent of backend/).
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    """Application settings with sensible defaults for local development."""

    app_name: str = "VOXARE"
    app_description: str = (
        "Context-aware voice gaming assistant for Clash Royale screenshot "
        "analysis and simulated strategic recommendations."
    )
    app_version: str = "0.1.0"
    environment: str = os.getenv("VOXARE_ENV", "development")

    # API server defaults
    host: str = os.getenv("VOXARE_HOST", "127.0.0.1")
    port: int = int(os.getenv("VOXARE_PORT", "8000"))

    # Project paths
    project_root: Path = PROJECT_ROOT
    assets_dir: Path = PROJECT_ROOT / "assets"
    screenshots_dir: Path = Path(
        os.getenv("VOXARE_SCREENSHOTS_DIR", str(PROJECT_ROOT / "assets" / "screenshots"))
    )

    # Local speech model directory (used starting in Milestone 3)
    vosk_model_dir: Path = Path(
        os.getenv("VOXARE_VOSK_MODEL_DIR", str(PROJECT_ROOT / "models" / "vosk"))
    )


settings = Settings()
