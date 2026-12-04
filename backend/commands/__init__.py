"""Natural-language gaming command parsing and safe correction module."""

from backend.commands.intent_parser import (
    CARD_ALIASES,
    DEPLOYMENT_VERBS,
    apply_safe_transcript_corrections,
    extract_card_from_text,
    extract_location_from_text,
    parse_gaming_command,
)

__all__ = [
    "CARD_ALIASES",
    "DEPLOYMENT_VERBS",
    "apply_safe_transcript_corrections",
    "extract_card_from_text",
    "extract_location_from_text",
    "parse_gaming_command",
]
