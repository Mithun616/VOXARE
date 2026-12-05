"""Deterministic gaming-aware command understanding and safe transcript correction.

Keeps speech recognition separate from command interpretation, preserves the
original recognized transcript, and requires confirmation whenever a correction
is proposed or an instruction is ambiguous.
"""

import difflib
import re
from typing import Dict, List, Optional, Set, Tuple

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
    "mortar": "Mortar",
    "ice spirit": "Ice Spirit",
    "goblin gang": "Goblin Gang",
    "skeleton barrel": "Skeleton Barrel",
    "the log": "The Log",
    "royal giant": "Royal Giant",
    "electro wizard": "Electro Wizard",
    "bandit": "Bandit",
    "lumberjack": "Lumberjack",
    "dark prince": "Dark Prince",
    "mega knight": "Mega Knight",
    "x-bow": "X-Bow",
    "tesla": "Tesla",
    "inferno tower": "Inferno Tower",
    "mirror": "Mirror",
    "rocket": "Rocket",
    "poison": "Poison",
    "tornado": "Tornado",
    "freeze": "Freeze",
    "graveyard": "Graveyard",
    "rage": "Rage",
    "miner": "Miner",
    "sparky": "Sparky",
    "bowler": "Bowler",
    "princess": "Princess",
    "dart goblin": "Dart Goblin",
    "bats": "Bats",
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

_FILLER_PATTERN = re.compile(
    r"\b(?:um+|uh+|ah+|er+|hmm+|please|okay|ok|hey\s+voxare|voxare|just)\b",
    flags=re.IGNORECASE,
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
        r"\blift lane\b",
        "left lane",
        "Phonetic confusion between 'lift' and 'left' before 'lane'.",
    ),
    (
        r"\bwrite lane\b",
        "right lane",
        "Homophone confusion between 'write' and 'right' before 'lane'.",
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
        r"\b(?:wall|val) carry\b",
        "valkyrie",
        "Accent/phonetic confusion for card name 'Valkyrie'.",
    ),
    (
        r"\bvalkyri\b",
        "valkyrie",
        "Normalized truncated spelling of 'Valkyrie'.",
    ),
    (
        r"\bhog writer\b",
        "hog rider",
        "Phonetic confusion between 'writer' and 'rider' in 'Hog Rider'.",
    ),
    (
        r"\bhard rider\b",
        "hog rider",
        "Phonetic confusion between 'hard' and 'hog' in 'Hog Rider'.",
    ),
    (
        r"\b(play|deploy|drop|place|use|put|send)\s+night\b",
        r"\1 knight",
        "Did you mean Knight? Homophone 'night' following deployment verb likely refers to 'Knight'.",
    ),
    (
        r"\bmore\s+tar\b",
        "mortar",
        "Did you mean Mortar? Phonetic phrase 'more tar' matches card 'Mortar'.",
    ),
    (
        r"\bmortor\b",
        "mortar",
        "Did you mean Mortar? Spelling/ASR variant 'mortor' matches card 'Mortar'.",
    ),
    (
        r"\bgaint\b",
        "giant",
        "Did you mean Giant? Spelling variant 'gaint' matches card 'Giant'.",
    ),
    (
        r"\bknite\b",
        "knight",
        "Did you mean Knight? Spelling variant 'knite' matches card 'Knight'.",
    ),
]

_AMBIGUOUS_TOKEN_PATTERNS: List[Tuple[str, str, str]] = [
    (
        r"\bblood\b",
        "bridge (unconfirmed)",
        "Standalone 'blood' has no side context; refusing automatic replacement.",
    ),
    (
        r"\bgoblin\b(?!\s+(?:barrel|hut)\b)",
        "Goblin Barrel / Goblin Hut / Goblins",
        "Ambiguous 'goblin' could match multiple cards; refusing automatic selection.",
    ),
    (
        r"\bskeleton\b(?!\s+army\b)",
        "Skeleton Army (unconfirmed)",
        "Incomplete card phrase 'skeleton'; confirmation required.",
    ),
    (
        r"\bball\b",
        "Fireball (unconfirmed)",
        "Ambiguous fragment 'ball' without 'fire'; refusing automatic card replacement.",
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


def _strip_filler_words(text: str) -> str:
    """Remove conversational filler words from the working parse copy only."""
    cleaned = _FILLER_PATTERN.sub(" ", text)
    return _normalize_whitespace(cleaned)


_NON_CARD_STOPWORDS: Set[str] = {
    *DEPLOYMENT_VERBS,
    "save",
    "hold",
    "wait",
    "elixir",
    "left",
    "right",
    "center",
    "middle",
    "bridge",
    "lane",
    "tower",
    "princess",
    "king",
    "behind",
    "front",
    "near",
    "onto",
    "into",
    "from",
    "with",
    "that",
    "this",
    "there",
    "where",
    "which",
    "what",
    "about",
    "around",
    "something",
    "nothing",
    "someone",
    "anyone",
    "blood",
    "goblin",
    "skeleton",
    "ball",
    "card",
    "cards",
    "unit",
    "units",
    "troop",
    "enemy",
    "arena",
    "battle",
    "deploying",
    "playing",
    "dropping",
    "placing",
    "using",
}


def _propose_fuzzy_card_suggestions(
    working: str,
    corrections: List[TranscriptCorrection],
) -> Tuple[str, List[TranscriptCorrection]]:
    """Suggest closest Clash Royale card names for misheard single tokens without auto-executing."""
    if corrections or extract_card_from_text(working) is not None:
        return working, corrections

    single_aliases = [
        alias
        for alias in CARD_ALIASES
        if " " not in alias and "." not in alias and "-" not in alias
    ]
    updated = working
    proposed_corrections = list(corrections)

    for match in re.finditer(r"\b([a-z]{5,})\b", working):
        token = match.group(1).lower()
        if token in _NON_CARD_STOPWORDS or token in CARD_ALIASES:
            continue
        matches = difflib.get_close_matches(token, single_aliases, n=1, cutoff=0.80)
        if not matches:
            continue
        best_alias = matches[0]
        canonical = CARD_ALIASES[best_alias]
        updated = re.sub(rf"\b{re.escape(token)}\b", best_alias, updated, count=1)
        proposed_corrections.append(
            TranscriptCorrection(
                original_phrase=token,
                proposed_phrase=best_alias,
                reason=f"Did you mean {canonical}? Fuzzy match for '{token}' (requires confirmation).",
                ambiguous=False,
            )
        )
        break

    return updated, proposed_corrections


def apply_safe_transcript_corrections(
    original_transcript: str,
) -> Tuple[str, List[TranscriptCorrection]]:
    """Propose conservative corrections without mutating the original transcript."""
    working = _strip_filler_words(_normalize_whitespace(original_transcript).lower())
    corrections: List[TranscriptCorrection] = []

    for pattern, replacement, reason in _SAFE_CORRECTION_RULES:
        match = re.search(pattern, working, flags=re.IGNORECASE)
        if match:
            original_phrase = match.group(0)
            resolved_phrase = match.expand(replacement)
            working = re.sub(pattern, replacement, working, flags=re.IGNORECASE)
            corrections.append(
                TranscriptCorrection(
                    original_phrase=original_phrase,
                    proposed_phrase=resolved_phrase,
                    reason=reason,
                    ambiguous=False,
                )
            )

    # Detect inherently ambiguous terms that must NOT be auto-replaced.
    if not corrections:
        for pattern, proposed_hint, reason in _AMBIGUOUS_TOKEN_PATTERNS:
            match = re.search(pattern, working, flags=re.IGNORECASE)
            if match:
                corrections.append(
                    TranscriptCorrection(
                        original_phrase=match.group(0),
                        proposed_phrase=proposed_hint,
                        reason=reason,
                        ambiguous=True,
                    )
                )

    working, corrections = _propose_fuzzy_card_suggestions(working, corrections)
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


def _build_suggested_interpretation(actions: List[ParsedAction]) -> Optional[str]:
    """Build a concise suggested interpretation only from unambiguous parsed evidence."""
    parts: List[str] = []
    for action in actions:
        if action.action == CommandActionType.SAVE_ELIXIR:
            parts.append("Save Elixir")
            continue
        if action.action == CommandActionType.DEPLOY and action.card:
            if (
                action.target_type != TargetType.UNKNOWN
                and action.target_side != TargetSide.UNKNOWN
                and action.target_phrase
            ):
                parts.append(f"Play {action.card} at {action.target_phrase}")
            else:
                parts.append(f"Play {action.card}")
    return "; ".join(parts) if parts else None


def parse_gaming_command(
    transcript: str,
    asr_confidence: Optional[float] = None,
    min_confidence: float = 0.65,
) -> CommandParseResponse:
    """Parse an English voice transcript into structured Clash Royale commands."""
    original = transcript.strip()
    if not original:
        return CommandParseResponse(
            original_transcript="",
            proposed_transcript=None,
            suggested_interpretation=None,
            actions=[],
            corrections=[],
            asr_confidence=asr_confidence,
            confirmation_required=True,
            executable=False,
            status=ParsingStatus.UNRECOGNIZED,
            message="Empty transcript; please repeat your command.",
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
            suggested_interpretation=None,
            actions=actions,
            corrections=corrections,
            asr_confidence=asr_confidence,
            confirmation_required=True,
            executable=False,
            status=ParsingStatus.UNRECOGNIZED,
            message="Could not identify a valid gaming command; please repeat the command.",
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
        # Only suggest an interpretation when evidence contains an unambiguous card (e.g., "Modi Fireball")
        # and no ambiguous token rule triggered (never guess ambiguous fragments like "goblin" or "blood").
        has_ambiguous_token = any(c.ambiguous for c in corrections)
        suggested = None if has_ambiguous_token else _build_suggested_interpretation(actions)
        return CommandParseResponse(
            original_transcript=original,
            proposed_transcript=proposed_transcript,
            suggested_interpretation=suggested,
            actions=actions,
            corrections=corrections,
            asr_confidence=asr_confidence,
            confirmation_required=True,
            executable=False,
            status=ParsingStatus.AMBIGUOUS,
            message=(
                f"Suggested '{suggested}', but card/location details are incomplete; "
                "please confirm or repeat with a lane or bridge."
                if suggested
                else "Command has missing or ambiguous card/location details; please repeat the command."
            ),
        )

    if corrections:
        return CommandParseResponse(
            original_transcript=original,
            proposed_transcript=proposed_transcript,
            suggested_interpretation=proposed_transcript,
            actions=actions,
            corrections=corrections,
            asr_confidence=asr_confidence,
            confirmation_required=True,
            executable=False,
            status=ParsingStatus.NEEDS_CONFIRMATION,
            message=(
                "Proposed transcript correction applied for preview; "
                "confirm before accepting command."
            ),
        )

    low_asr_conf = asr_confidence is not None and asr_confidence < min_confidence
    low_action_conf = any(action.confidence < min_confidence for action in actions)
    if low_asr_conf or low_action_conf:
        return CommandParseResponse(
            original_transcript=original,
            proposed_transcript=None,
            suggested_interpretation=_build_suggested_interpretation(actions),
            actions=actions,
            corrections=[],
            asr_confidence=asr_confidence,
            confirmation_required=True,
            executable=False,
            status=ParsingStatus.NEEDS_CONFIRMATION,
            message=(
                f"Recognition confidence below threshold ({min_confidence:.2f}); "
                "please confirm or repeat the command."
            ),
        )

    return CommandParseResponse(
        original_transcript=original,
        proposed_transcript=None,
        suggested_interpretation=None,
        actions=actions,
        corrections=[],
        asr_confidence=asr_confidence,
        confirmation_required=False,
        executable=True,
        status=ParsingStatus.PARSED,
        message=f"Parsed {len(actions)} structured gaming command(s).",
    )
