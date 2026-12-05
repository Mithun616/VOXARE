# VOXARE YOLO11s Vision Diagnosis & Limitations

Date: 2026-12-05  
Model verified: `models/yolo/best.onnx` (`YOLO11s`, `CPUExecutionProvider`, `155` classes, input `images: [batch, 3, 640, 640]`, output `output0: [batch, 159, anchors]`, `end2end=False`)

## Root-Cause Classification

**Primary cause: Dataset-Domain Gap** (isolated card artwork vs. full `720x1600` multi-object arena screenshots).

- There is **no preprocessing bug, no letterbox/un-padding bug, no RGB/BGR channel bug, no normalization bug, and no class-mapping bug** in `backend/vision/yolo_detector.py`.
- The model metadata confirms it was trained on `/content/clash_royale_dataset/data.yaml` across 155 card names. When given cropped individual card portraits (`120x160` / `125x160`) from the bottom hand tray, the ONNX model classifies the card accurately at **85.2%–99.2% confidence**.
- When given full `720x1600` mobile gameplay screenshots (`aspect = 0.450`) containing small arena units on grass plus HUD overlays, the model produces near-zero confidences (`0.0638`–`0.1604`) on 4 of 5 screenshots and wide region-spanning domain-mismatch boxes on `game_screen_02.png`.

## Full-Screenshot Results (`assets/screenshots/`)

| Image | Size (Aspect) | Top Raw Prediction | Detections (`conf >= 0.25`) | `conf >= 0.10` (Before / After NMS) | `conf >= 0.05` (Before / After NMS) | Inference (ms) |
|---|---|---|---|---|---|---|
| `game_screen_01.png` | `720x1600` (`0.450`) | `skeleton-barrel-evo` (`0.1334`) | `0` | `2` / `1` (`skeleton-barrel-evo: 0.1334`) | `9` / `2` (`skeleton-barrel-evo: 0.1334`, `mortar: 0.0823`) | `154.7` |
| `game_screen_02.png` | `720x1600` (`0.450`) | `mortar` (`0.6476`) | `2` (`mortar: 0.6476 [6,0,719,536]`, `skeleton-barrel-evo: 0.2533 [130,1373,707,1589]`) | `14` / `3` (`+ ice-spirit: 0.2168`) | `21` / `4` (`+ mortar: 0.0878`) | `157.8` |
| `game_screen_03.png` | `720x1600` (`0.450`) | `skeleton-barrel-evo` (`0.0638`) | `0` | `0` / `0` | `3` / `2` (`skeleton-barrel-evo: 0.0638`, `mortar: 0.0529`) | `146.9` |
| `game_screen_04.png` | `720x1600` (`0.450`) | `mortar` (`0.1604`) | `0` | `2` / `1` (`mortar: 0.1604`) | `4` / `2` (`mortar: 0.1604`, `mortar: 0.0540`) | `146.9` |
| `game_screen_05.png` | `720x1600` (`0.450`) | `mortar` (`0.1377`) | `0` | `1` / `1` (`mortar: 0.1377`) | `2` / `1` (`mortar: 0.1377`) | `158.7` |

Diagnostic box overlays are saved locally in the git-ignored folder `debug/overlays/`.

### Important Observation on `game_screen_02.png`
- Visually inspecting `game_screen_02.png` shows Bowler and 3 Minions attacking Trainer Mike's King Tower inside Clash Royale's red destroyed-tower deploy boundary (`[6, 0, 719, 536]`). There is **no Mortar unit** on the arena.
- The `mortar` (`0.6476`) detection covers nearly the entire upper deploy region (`713x536 px`) and `skeleton-barrel-evo` (`0.2533`) wraps the entire 4-card bottom hand tray (`577x216 px`). Both are domain-gap false positives triggered by large UI regions rather than small battlefield sprites.
- Therefore, **`game_screen_02.png` is useful to verify deterministic ONNX end-to-end execution and Context Fusion (`matched` -> `read_only_query`), but must NOT be presented as accurate real-world battlefield troop localization**.

## Cropped Hand-Card Sanity Checks (`conf >= 0.05`)

Cropping single card icons (`120x160` / `125x160`) out of the hand tray in `game_screen_01..03`:

| Cropped Card Patch | Dimensions | Top Detection | Confidence | Ground Truth Card |
|---|---|---|---|---|
| `gs01_card_arrows` | `120x160` | `arrows` | `0.9676` | Arrows |
| `gs01_card_fireball` | `125x160` | `fireball` | `0.8524` | Fireball |
| `gs01_card_giant` | `125x160` | `giant` | `0.9611` | Giant |
| `gs02_card_arrows` | `120x160` | `arrows` | `0.9676` | Arrows |
| `gs02_card_mini_pekka` | `125x160` | `mini-pekka` | `0.9608` | Mini P.E.K.K.A |
| `gs02_card_musketeer` | `125x160` | *(none)* | `< 0.05` | Musketeer |
| `gs02_card_knight` | `125x160` | `knight` | `0.9415` | Knight |
| `gs03_card_minions` | `125x160` | `minions` | `0.9336` | Minions |
| `gs03_card_archers` | `125x160` | `archers` | `0.9917` | Archers |
| `gs03_card_giant` | `125x160` | `giant` | `0.9693` | Giant |
| `gs03_card_knight` | `125x160` | `knight` | `0.8971` | Knight |

## Preprocessing & Decoding Verification

1. **Letterbox & Un-Padding (`letterbox_bgr_to_yolo_tensor`, `decode_yolo_output`)**:
   - On `720x1600`: `scale = min(640/720, 640/1600) = 0.4`, `new_w = 288`, `new_h = 640`, `pad_left = 176`, `pad_top = 0`.
   - Synthetic known-rectangle roundtrip (`(120, 340, 360, 780)` on `720x1600`) restored exact `x1=120, y1=340, x2=360, y2=780` (regression test added in `tests/test_yolo_vision.py`).
2. **RGB vs. BGR Channel Order**:
   - Running `gs01_card_giant` with standard BGR->RGB conversion yields `giant (0.9611)`. Intentionally feeding swapped channels yields `ice-golem (0.1704)` and `bowler (0.1111)`. Channel order in `yolo_detector.py` is confirmed correct.
3. **Tensor Contract**: `1x3x640x640` float32 normalized `[0.0, 1.0]` NCHW matches ONNX `images` input; `output0` shape `(1, 159, 8400)` (`4` xywh + `155` class scores, `end2end=False`) decodes cleanly.

## Demo Scope Recommendation

- Do **not** retrain the model without an annotated full-arena battlefield dataset (with small-object bounding boxes across troops, buildings, spells, and towers).
- Restrict live demonstration scripts to:
  1. `game_screen_02.png` for demonstrating live ONNX execution + fusion pipeline mechanics (`mortar` grounded at `64.8%` with explicit caveat that this box reflects a domain-gap artifact covering the upper arena), `not_detected` on absent card queries, and ambiguity/Mock-Arena confirmation gates.
  2. `game_screen_01.png` for demonstrating an honest empty detection state (`0` detections above threshold `0.25`, no fabricated boxes).
