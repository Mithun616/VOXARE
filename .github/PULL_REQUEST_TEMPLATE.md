## Summary
Describe the changes in this pull request concisely.

## Safety Checklist
- [ ] Live Clash Royale remains strictly non-automated (no ADB/PyAutoGUI/input injection).
- [ ] `ExecutionMode.ADVISORY_ONLY` remains read-only (`executed=False`).
- [ ] No real secrets, `.env` values, large speech model binaries, or personal audio WAV files are committed.
- [ ] Any documented numbers come directly from verified test or benchmark runs.

## Verification Run
- [ ] `.\.venv\Scripts\python.exe -m ruff check backend tests`
- [ ] `.\.venv\Scripts\python.exe -m ruff format --check backend tests`
- [ ] `.\.venv\Scripts\python.exe -m mypy backend`
- [ ] `.\.venv\Scripts\python.exe -m pytest --cov=backend --cov-report=term-missing`
- [ ] `cd dashboard && npm run lint && npm test && npm run build`
