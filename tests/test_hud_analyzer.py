"""Tests for calibrated Clash Royale HUD analyzer and vision HTTP endpoint."""

from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app
from backend.vision import analyze_hud_screenshot

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SCREENSHOTS_DIR = PROJECT_ROOT / "assets" / "screenshots"


def test_hud_analyzer_calibrated_elixir_on_reference_screenshots() -> None:
    """Verified bottom-HUD screenshots should report accurate elixir counts and 4 card slots."""
    expected = {
        "game_screen_01.png": 8,
        "game_screen_02.png": 4,
        "game_screen_03.png": 5,
    }
    for filename, expected_elixir in expected.items():
        result = analyze_hud_screenshot(SCREENSHOTS_DIR / filename)
        assert result.original_dimensions.width == 720
        assert result.original_dimensions.height == 1600
        assert result.hud_detected is True
        assert result.elixir_estimate == expected_elixir
        assert len(result.card_slots) == 4
        assert result.card_identification_supported is False
        assert all(slot.recognized_card is None for slot in result.card_slots)


def test_hud_analyzer_handles_screenshot_without_bottom_hud() -> None:
    """Screenshots without a bottom card/elixir HUD (game_screen_04) must report hud_detected=False."""
    result = analyze_hud_screenshot(SCREENSHOTS_DIR / "game_screen_04.png")
    assert result.hud_detected is False
    assert result.elixir_estimate is None
    assert result.card_slots == []
    assert len(result.limitations) >= 1


def test_vision_analyze_hud_endpoint_handles_valid_and_invalid_uploads() -> None:
    """POST /api/vision/analyze-hud analyzes PNG images and rejects invalid payloads with 400."""
    client = TestClient(app)
    img_bytes = (SCREENSHOTS_DIR / "game_screen_01.png").read_bytes()

    ok_res = client.post(
        "/api/vision/analyze-hud",
        files={"file": ("game_screen_01.png", img_bytes, "image/png")},
    )
    assert ok_res.status_code == 200
    payload = ok_res.json()
    assert payload["hud_detected"] is True
    assert payload["elixir_estimate"] == 8
    assert len(payload["card_slots"]) == 4

    bad_res = client.post(
        "/api/vision/analyze-hud",
        files={"file": ("corrupt.png", b"not-an-image", "image/png")},
    )
    assert bad_res.status_code == 400
