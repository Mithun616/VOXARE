"""Shared Pydantic data models for VOXARE."""

from backend.models.battlefield import (
    BattlefieldAnalysisResult,
    BattlefieldRegion,
    DeploymentRestrictions,
    DeploymentRestrictionStatus,
    NormalizedBox,
    RegionSource,
    TowerCondition,
    TowerState,
)
from backend.models.speech import (
    SpeechEngineStatus,
    SpeechHealthResponse,
    TranscriptionResponse,
    TranscriptionStatus,
)
from backend.models.vision import (
    ImageDimensions,
    ImageProcessingStatus,
    ScreenshotLoadResult,
    ScreenshotMetadata,
)

__all__ = [
    "BattlefieldAnalysisResult",
    "BattlefieldRegion",
    "DeploymentRestrictions",
    "DeploymentRestrictionStatus",
    "ImageDimensions",
    "ImageProcessingStatus",
    "NormalizedBox",
    "RegionSource",
    "ScreenshotLoadResult",
    "ScreenshotMetadata",
    "SpeechEngineStatus",
    "SpeechHealthResponse",
    "TowerCondition",
    "TowerState",
    "TranscriptionResponse",
    "TranscriptionStatus",
]
