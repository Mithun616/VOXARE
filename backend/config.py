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
    cors_origins: tuple[str, ...] = tuple(
        origin.strip()
        for origin in os.getenv(
            "VOXARE_CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
        ).split(",")
        if origin.strip()
    )

    # Project paths
    project_root: Path = PROJECT_ROOT
    assets_dir: Path = PROJECT_ROOT / "assets"
    screenshots_dir: Path = Path(
        os.getenv("VOXARE_SCREENSHOTS_DIR", str(PROJECT_ROOT / "assets" / "screenshots"))
    )

    # Local speech model directories (kept outside Git under /models/)
    vosk_model_dir: Path = Path(
        os.getenv("VOXARE_VOSK_MODEL_DIR", str(PROJECT_ROOT / "models" / "vosk"))
    )
    faster_whisper_model_size: str = os.getenv("VOXARE_WHISPER_MODEL", "base.en")
    faster_whisper_model_dir: Path = Path(
        os.getenv(
            "VOXARE_WHISPER_MODEL_DIR",
            str(PROJECT_ROOT / "models" / "faster-whisper"),
        )
    )
    faster_whisper_device: str = os.getenv("VOXARE_WHISPER_DEVICE", "auto")
    faster_whisper_compute_type: str = os.getenv("VOXARE_WHISPER_COMPUTE_TYPE", "auto")

    # Local personal voice benchmark dataset (ignored in Git)
    benchmark_audio_dir: Path = Path(
        os.getenv(
            "VOXARE_BENCHMARK_AUDIO_DIR",
            str(PROJECT_ROOT / "assets" / "audio" / "benchmark"),
        )
    )


settings = Settings()
