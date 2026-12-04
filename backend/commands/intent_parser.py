"""Deterministic gaming-aware command understanding and safe transcript correction.

Keeps speech recognition separate from command interpretation, preserves the
original recognized transcript, and requires confirmation whenever a correction
is proposed or an instruction is ambiguous.
"""

import re
from typing import Dict, List, Optional, Tuple

from backend.models.commands import (
    CommandActionType,
    CommandParseResponse,
    ParsedAction,
    ParsingStatus,
    TargetSide,
    TargetType,
    TranscriptCorrection,
)


# Canonical Clash Royale card dictionary mapped from lowercase aliases.
CARD_ALIASES: Dict[str, str] = {
    "mini p.e.k.k.a": "Mini P.E.K.K.A",
    "mini pekka": "Mini P.E.K.K.A",
    "p.e.k.k.a": "P.E.K.K.A",
    "pekka": "P.E.K.K.A",
    "hog rider": "Hog Rider",
    "baby dragon": "Baby Dragon",
    "skeleton army": "Skeleton Army",
    "goblin barrel": "Goblin Barrel",
    "goblin hut": "Goblin Hut",
    "spear goblins": "Spear Goblins",
    "fireball": "Fireball",
    "valkyrie": "Valkyrie",
    "musketeer": "Musketeer",
    "arrows": "Arrows",
    "minions": "Minions",
    "archers": "Archers",
    "knight": "Knight",
    "giant": "Giant",
    "wizard": "Wizard",
    "prince": "Prince",
    "witch": "Witch",
    "balloon": "Balloon",
    "bomber": "Bomber",
    "cannon": "Cannon",
    "tombstone": "Tombstone",
    "goblins": "Goblins",
    "zap": "Zap",
}

DEPLOYMENT_VERBS: Tuple[str, ...] = (
    "play",
    "deploy",
    "drop",
    "place",
    "use",
    "put",
    "send",
    "cast",
)

# Conservative phrase-level phonetic confusions observed or expected in gaming STT.
# Tuple format: (pattern, replacement, reason)
_SAFE_CORRECTION_RULES: List[Tuple[str, str, str]] = [
    (
        r"\blift the blood\b",
        "left bridge",
        "Common offline STT phonetic confusion near deployment location context.",
    ),
    (
        r"\bleft blood\b",
        "left bridge",
        "Phonetic confusion between 'blood' and 'bridge' in arena location context.",
    ),
    (
        r"\bright blood\b",
        "right bridge",
        "Phonetic confusion between 'blood' and 'bridge' in arena location context.",
    ),
    (
        r"\blift bridge\b",
        "left bridge",
        "Phonetic confusion between 'lift' and 'left' before 'bridge'.",
    ),
    (
        r"\bwrite bridge\b",
        "right bridge",
        "Homophone confusion between 'write' and 'right' before 'bridge'.",
    ),
    (
        r"\bfire ball\b",
        "fireball",
        "Joined two-word spell name 'fire ball' into 'fireball'.",
    ),
    (
        r"\bmini peka\b",
        "mini pekka",
        "Normalized phonetic spelling of 'Mini P.E.K.K.A'.",
    ),
    (
        r"\bmini pecker\b",
        "mini pekka",
        "Phonetic confusion for card name 'Mini P.E.K.K.A'.",
    ),
    (
        r"\bwall kyrie\b",
        "valkyrie",
        "Phonetic confusion for card name 'Valkyrie'.",
    ),
    (
        r"\bvalkyri\b",
        "valkyrie",
        "Normalized truncated spelling of 'Valkyrie'.",
    ),
]

_LOCATION_PATTERNS: List[Tuple[str, TargetType, TargetSide, str]] = [
    (r"\bleft bridge\b", TargetType.BRIDGE, TargetSide.LEFT, "left bridge"),
    (r"\bright bridge\b", TargetType.BRIDGE, TargetSide.RIGHT, "right bridge"),
    (r"\bleft lane\b", TargetType.LANE, TargetSide.LEFT, "left lane"),
    (r"\bright lane\b", TargetType.LANE, TargetSide.RIGHT, "right lane"),
    (r"\bleft(?: princess)? tower\b", TargetType.TOWER, TargetSide.LEFT, "left tower"),
    (r"\bright(?: princess)? tower\b", TargetType.TOWER, TargetSide.RIGHT, "right tower"),
    (r"\b(?:behind (?:the )?)?king tower\b", TargetType.TOWER, TargetSide.CENTER, "king tower"),
    (r"\b(?:in the )?(?:middle|center)\b", TargetType.MIDDLE, TargetSide.CENTER, "middle"),
]


def _normalize_whitespace(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip())


def apply_safe_transcript_corrections(
    original_transcript: str,
) -> Tuple[str, List[TranscriptCorrection]]:
    """Propose conservative corrections without mutating the original transcript."""
    working = _normalize_whitespace(original_transcript).lower()
    corrections: List[TranscriptCorrection] = []

    for pattern, replacement, reason in _SAFE_CORRECTION_RULES:
        match = re.search(pattern, working, flags=re.IGNORECASE)
        if match:
            original_phrase = match.group(0)
            working = re.sub(pattern, replacement, working, flags=re.IGNORECASE)
            corrections.append(
                TranscriptCorrection(
                    original_phrase=original_phrase,
                    proposed_phrase=replacement,
                    reason=reason,
                    ambiguous=False,
                )
            )

    # Detect inherently ambiguous terms that must NOT be auto-replaced.
    if re.search(r"\bblood\b", working) and not corrections:
        corrections.append(
            TranscriptCorrection(
                original_phrase="blood",
                proposed_phrase="bridge (unconfirmed)",
                reason="Standalone 'blood' has no side context; refusing automatic replacement.",
                ambiguous=True,
            )
        )

    return _normalize_whitespace(working), corrections


def _split_clauses(text: str) -> List[str]:
    """Split multi-step voice utterances into individual action clauses."""
    # Split on explicit sequence markers first (preserve dots inside acronyms like P.E.K.K.A).
    verb_pattern = "|".join(DEPLOYMENT_VERBS + ("save", "hold", "wait"))
    # Replace ", and then ", " and then ", " then ", ";", ",", or sentence-ending "." with a delimiter.
    prepared = re.sub(r"\b(?:and\s+)?then\b", "|", text, flags=re.IGNORECASE)
    prepared = re.sub(r"[;,]+|\.(?=\s|$)", "|", prepared)
    # Split on "and <verb>" only when followed by another action verb.
    prepared = re.sub(
        rf"\band\s+(?=(?:{verb_pattern})\b)",
        "|",
        prepared,
        flags=re.IGNORECASE,
    )
    return [part.strip() for part in prepared.split("|") if part.strip()]


def extract_card_from_text(text: str) -> Optional[str]:
    """Return the canonical Clash Royale card name if present in text."""
    lowered = text.lower()
    for alias in sorted(CARD_ALIASES.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(alias)}\b", lowered):
            return CARD_ALIASES[alias]
    return None


def extract_location_from_text(
    text: str,
) -> Tuple[TargetType, TargetSide, Optional[str], bool]:
    """Extract (target_type, target_side, phrase, is_ambiguous) from a clause."""
    lowered = text.lower()
    for pattern, target_type, target_side, canonical_phrase in _LOCATION_PATTERNS:
        if re.search(pattern, lowered):
            return target_type, target_side, canonical_phrase, False

    # Partial / ambiguous location mentions (missing side or missing type).
    if re.search(r"\bbridge\b", lowered):
        return TargetType.BRIDGE, TargetSide.UNKNOWN, "bridge", True
    if re.search(r"\blane\b", lowered):
        return TargetType.LANE, TargetSide.UNKNOWN, "lane", True
    if re.search(r"\btower\b", lowered):
        return TargetType.TOWER, TargetSide.UNKNOWN, "tower", True
    if re.search(r"\bleft\b", lowered):
        return TargetType.UNKNOWN, TargetSide.LEFT, "left", True
    if re.search(r"\bright\b", lowered):
        return TargetType.UNKNOWN, TargetSide.RIGHT, "right", True

    return TargetType.UNKNOWN, TargetSide.UNKNOWN, None, False


def _parse_single_clause(clause: str) -> ParsedAction:
    lowered = clause.lower()

    if re.search(r"\b(?:save|hold|wait)\b.*\belixir\b|\bsave some elixir\b", lowered):
        return ParsedAction(
            action=CommandActionType.SAVE_ELIXIR,
            card=None,
            target_type=TargetType.UNKNOWN,
            target_side=TargetSide.UNKNOWN,
            target_phrase=None,
            confidence=0.92,
            notes="Parsed elixir-saving instruction.",
        )

    card = extract_card_from_text(lowered)
    target_type, target_side, target_phrase, location_ambiguous = extract_location_from_text(
        lowered
    )
    has_verb = any(re.search(rf"\b{v}\b", lowered) for v in DEPLOYMENT_VERBS)

    if card is None and target_type == TargetType.UNKNOWN and not has_verb:
        return ParsedAction(
            action=CommandActionType.UNKNOWN,
            card=None,
            target_type=TargetType.UNKNOWN,
            target_side=TargetSide.UNKNOWN,
            target_phrase=None,
            confidence=0.0,
            notes=f"No recognized card, action verb, or battlefield target in '{clause}'.",
        )

    if card is not None and not location_ambiguous and target_type != TargetType.UNKNOWN:
        confidence = 0.95 if has_verb else 0.82
        notes = "Parsed complete deployment command."
    elif card is not None and (location_ambiguous or target_type == TargetType.UNKNOWN):
        confidence = 0.55
        notes = (
            "Card recognized, but target location is missing or ambiguous."
            if target_phrase is None
            else f"Target '{target_phrase}' is ambiguous and needs clarification."
        )
    else:
        confidence = 0.40
        notes = "Deployment verb/target recognized, but card name is missing."

    return ParsedAction(
        action=CommandActionType.DEPLOY,
        card=card,
        target_type=target_type,
        target_side=target_side,
        target_phrase=target_phrase,
        confidence=confidence,
        notes=notes,
    )


def parse_gaming_command(transcript: str) -> CommandParseResponse:
    """Parse an English voice transcript into structured Clash Royale commands."""
    original = transcript.strip()
    if not original:
        return CommandParseResponse(
            original_transcript="",
            proposed_transcript=None,
            actions=[],
            corrections=[],
            confirmation_required=True,
            status=ParsingStatus.UNRECOGNIZED,
            message="Empty transcript; no command to parse.",
        )

    corrected_text, corrections = apply_safe_transcript_corrections(original)
    has_non_ambiguous_fix = any(not c.ambiguous for c in corrections)
    proposed_transcript = corrected_text if has_non_ambiguous_fix else None

    clauses = _split_clauses(corrected_text)
    actions = [_parse_single_clause(clause) for clause in clauses]

    if not actions or all(a.action == CommandActionType.UNKNOWN for a in actions):
        return CommandParseResponse(
            original_transcript=original,
            proposed_transcript=proposed_transcript,
            actions=actions,
            corrections=corrections,
            confirmation_required=True,
            status=ParsingStatus.UNRECOGNIZED,
            message="Could not identify a valid gaming command in the transcript.",
        )

    any_ambiguous = any(c.ambiguous for c in corrections) or any(
        a.action == CommandActionType.UNKNOWN
        or (
            a.action == CommandActionType.DEPLOY
            and (
                a.card is None
                or a.target_type == TargetType.UNKNOWN
                or a.target_side == TargetSide.UNKNOWN
            )
        )
        for a in actions
    )

    if any_ambiguous:
        return CommandParseResponse(
            original_transcript=original,
            proposed_transcript=proposed_transcript,
            actions=actions,
            corrections=corrections,
            confirmation_required=True,
            status=ParsingStatus.AMBIGUOUS,
            message=(
                "Command has missing or ambiguous card/location details; "
                "manual confirmation is required before acting."
            ),
        )

    if corrections:
        return CommandParseResponse(
            original_transcript=original,
            proposed_transcript=proposed_transcript,
            actions=actions,
            corrections=corrections,
            confirmation_required=True,
            status=ParsingStatus.NEEDS_CONFIRMATION,
            message=(
                "Proposed transcript correction applied for preview; "
                "confirm before executing any action."
            ),
        )

    return CommandParseResponse(
        original_transcript=original,
        proposed_transcript=None,
        actions=actions,
        corrections=[],
        confirmation_required=False,
        status=ParsingStatus.PARSED,
        message=f"Parsed {len(actions)} structured gaming command(s).",
    )
