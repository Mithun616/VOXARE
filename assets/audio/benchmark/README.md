# Local Voice Benchmark Dataset

Store personal microphone test recordings (`.wav`) and your confirmed `manifest.json` in this directory (`assets/audio/benchmark/`). Personal `.wav` recordings and `manifest.json` are excluded from Git via `.gitignore`.

## Starter Command Prompts

Record each prompt naturally using the VOXARE dashboard **Benchmark** mode with **Save WAV locally** enabled, and confirm the exact ground-truth transcript for your recording:

1. `"Play Fireball near the left bridge."`
2. `"Play Fireball near the right bridge."`
3. `"Drop Valkyrie in the middle."`
4. `"Deploy Knight in the left lane."`
5. `"Place Archers behind the king tower."`
6. `"Save some elixir."`
7. `"Play Fireball at the right bridge."`
8. `"Deploy Valkyrie near the left tower."`

## Manifest Format (`manifest.json`)

```json
[
  {
    "filename": "sample_20261204_215000_000001.wav",
    "confirmed_transcript": "Play Fireball near the left bridge.",
    "audio_duration_seconds": 2.4,
    "recorded_at_utc": "2026-12-04T16:20:00+00:00"
  }
]
```
