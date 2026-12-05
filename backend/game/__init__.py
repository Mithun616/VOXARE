"""Live browser game integration package for webroyale.dev Training Camp."""

from backend.game.webroyale_controller import (
    HAND_SUGGESTION_CONF_THRESHOLD,
    WHITELISTED_GAME_REGIONS,
    WebRoyaleController,
    load_deck_mapping,
    load_webroyale_coords,
    map_parsed_target_to_region,
    measure_elixir_from_frame,
)

__all__ = [
    "HAND_SUGGESTION_CONF_THRESHOLD",
    "WHITELISTED_GAME_REGIONS",
    "WebRoyaleController",
    "load_deck_mapping",
    "load_webroyale_coords",
    "map_parsed_target_to_region",
    "measure_elixir_from_frame",
]
