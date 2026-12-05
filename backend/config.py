"""Central configuration for the VOXARE backend."""

import os
from dataclasses import dataclass
from pathlib import Path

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

    # Local YOLO11s ONNX object-detection model (kept outside Git under /models/yolo/)
    yolo_model_path: Path = Path(
        os.getenv("VOXARE_YOLO_MODEL_PATH", str(PROJECT_ROOT / "models" / "yolo" / "best.onnx"))
    )
    yolo_default_conf_threshold: float = float(os.getenv("VOXARE_YOLO_CONF_THRESHOLD", "0.25"))
    yolo_default_iou_threshold: float = float(os.getenv("VOXARE_YOLO_IOU_THRESHOLD", "0.45"))

    # Local personal voice benchmark dataset (ignored in Git)
    benchmark_audio_dir: Path = Path(
        os.getenv(
            "VOXARE_BENCHMARK_AUDIO_DIR",
            str(PROJECT_ROOT / "assets" / "audio" / "benchmark"),
        )
    )

    # API safety, timeouts, and freshness limits
    rate_limit_per_min: int = int(os.getenv("VOXARE_RATE_LIMIT_PER_MIN", "30"))
    speech_timeout_seconds: float = float(os.getenv("VOXARE_SPEECH_TIMEOUT_SECONDS", "25.0"))
    max_state_age_ms: int = int(os.getenv("VOXARE_MAX_STATE_AGE_MS", "5000"))

    # Live browser fan-game integration (https://webroyale.dev/, Training Camp only)
    real_control_enabled_default: bool = (
        os.getenv("REAL_CONTROL_ENABLED", "false").strip().lower() == "true"
    )
    webroyale_url: str = os.getenv("VOXARE_WEBROYALE_URL", "https://webroyale.dev/")
    webroyale_coords_path: Path = Path(
        os.getenv(
            "VOXARE_WEBROYALE_COORDS_PATH",
            str(PROJECT_ROOT / "config" / "webroyale_coords.json"),
        )
    )
    webroyale_deck_path: Path = Path(
        os.getenv(
            "VOXARE_WEBROYALE_DECK_PATH",
            str(PROJECT_ROOT / "config" / "deck.json"),
        )
    )
    game_click_cooldown_seconds: float = float(
        os.getenv("VOXARE_GAME_CLICK_COOLDOWN_SECONDS", "0.8")
    )


settings = Settings()
