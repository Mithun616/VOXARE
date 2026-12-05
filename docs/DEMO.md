# VOXARE Guided Demo Script

Use this script for live demonstrations on the default **Voice + Vision** tab (`http://localhost:5173/`).
See [`VISION_LIMITATIONS.md`](VISION_LIMITATIONS.md) for the verified model domain-gap assessment before presenting object detection results.

## Preconditions

1. Backend started from the project `.venv` on port `8001`:
   ```powershell
   .venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8001
   ```
2. Header status pill reads **`Connected · Vision Ready`** (never green on `/health` alone).
3. Header displays permanent notice **`Advisory-only — real game is never controlled`**.
4. You may either click **Demo Mode** presets (which preload screenshot + command only) or follow each step manually. Every execution step still requires explicit user clicks.

---

## Scenario A — Grounded Visual Query (`"Where is Mortar?"` on Sample 02)

1. **Step 1:** Choose **Sample 02 — Trainer Mike (4 Elixir)** (or click Demo preset **A**).
2. **Step 2:** Type or speak `"Where is Mortar?"`.
3. **Click:** `Analyze Voice + Vision Context`.
4. **Expected Result:**
   - **Step 3 Overlay:** `mortar` (`64.8%`) highlighted with `Matched`; `skeleton-barrel-evo` (`25.3%`) flagged as **`uncertain`** (`< 45%`).
   - **Step 4 Cards:** `Speech Recognition`: `Not measured` (if typed), `Object Detection`: `64.8%`, `Context Match`: `matched`, `Command Validation`: `read_only_query`.
   - **Honest Caveat to State Aloud:** As documented in `VISION_LIMITATIONS.md`, this `mortar` box `[6, 0, 719, 536]` is a model domain-gap artifact over Trainer Mike's upper arena (the actual units visible are Bowler + Minions). It proves end-to-end ONNX grounding and spatial reporting, not real-world troop localization accuracy.

---

## Scenario B — Absent Object (`"Where is Hog Rider?"` on Sample 02)

1. **Step 1:** Keep **Sample 02**.
2. **Step 2:** Enter `"Where is Hog Rider?"` (Demo preset **B**).
3. **Click:** `Analyze Voice + Vision Context`.
4. **Expected Result:**
   - `Context Match` = **`not_detected`**.
   - **No fabricated box** is drawn or invented for `Hog Rider`.

---

## Scenario C — Ambiguous Card Reference (`"Play goblin at left bridge"` on Sample 02)

1. **Step 1:** Keep **Sample 02**.
2. **Step 2:** Enter `"Play goblin at left bridge"` (Demo preset **C**).
3. **Click:** `Analyze Voice + Vision Context`.
4. **Expected Result:**
   - `goblin` matches multiple card families (`Goblin Barrel / Goblin Hut / Goblins`) and triggers ambiguity (`ambiguous` / `blocked_ambiguous`).
   - Execution in Mock Arena remains blocked (`executable_in_mock_arena = false`).

---

## Scenario D — Valid Command with Mock Arena Confirmation (`"Play Giant at left bridge"` on Sample 02)

1. **Step 1:** Keep **Sample 02** (or check `Mock Arena` tab has 8 Elixir and `Giant` in hand).
2. **Step 2:** Enter `"Play Giant at left bridge"` (Demo preset **D**).
3. **Click:** `Analyze Voice + Vision Context`.
4. **Step 5 Click:** **`Confirm & Execute in Mock Arena`**.
5. **Expected Result:**
   - Command validates against Mock Arena state (never executes automatically before clicking Confirm).
   - Confirm updates **Mock Arena** state only; real Clash Royale remains untouched.

---

## Scenario E — Honest Empty Detection State (`Sample 01`)

1. **Step 1:** Choose **Sample 01 — Trainer Mike (8 Elixir)** (Demo preset **E**).
2. **Click:** **`Run Detection`** (`conf_threshold = 0.25`).
3. **Expected Result:**
   - Status badge turns **`Ready · 0 Detections (Empty Frame)`**.
   - Detection Results shows **`0`** objects and **`No objects detected above confidence threshold (0.25).`** without any error banner or hallucinated boxes.
