"""VOXARE Mock Arena and read-only Safe Execution Router (never automates live games)."""

from backend.simulation.execution_router import SafeExecutionRouter
from backend.simulation.mock_arena import (
    DEFAULT_CYCLE,
    DEFAULT_ELIXIR,
    DEFAULT_HAND,
    DEFAULT_NEXT_CARD,
    MockArena,
)

__all__ = [
    "DEFAULT_CYCLE",
    "DEFAULT_ELIXIR",
    "DEFAULT_HAND",
    "DEFAULT_NEXT_CARD",
    "MockArena",
    "SafeExecutionRouter",
]
