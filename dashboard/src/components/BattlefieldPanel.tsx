import { useState } from "react";
import type { ReferenceRegion, SampleScenario } from "../types/dashboard";

interface BattlefieldPanelProps {
  scenario: SampleScenario;
  regions: ReferenceRegion[];
  highlightedRegionId: string;
  isCommandValid: boolean;
  compact?: boolean;
}

export function BattlefieldPanel({
  scenario,
  regions,
  highlightedRegionId,
  isCommandValid,
  compact = true,
}: BattlefieldPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [showLanes, setShowLanes] = useState(true);
  const [showBridges, setShowBridges] = useState(true);
  const [showTowers, setShowTowers] = useState(true);

  const visibleRegions = regions.filter((region) => {
    if (region.category === "lane" && !showLanes) return false;
    if ((region.category === "bridge" || region.category === "boundary") && !showBridges)
      return false;
    if (region.category === "tower" && !showTowers) return false;
    return true;
  });

  const showExpanded = !compact || expanded;

  return (
    <div className={`vx-thumb-wrap ${showExpanded ? "is-expanded" : "is-compact"}`}>
      <div className="vx-arena-canvas">
        <img
          src={scenario.screenshotPath}
          alt={`Clash Royale ${scenario.label}`}
          className="vx-arena-img"
        />

        <div className="vx-arena-overlays" aria-label="Battlefield reference annotations">
          {visibleRegions.map((region) => {
            const [x1, y1, x2, y2] = region.normBox;
            const isTarget = region.id === highlightedRegionId;
            return (
              <div
                key={region.id}
                className={`vx-region-box cat-${region.category} ${
                  region.uncertain ? "is-uncertain" : ""
                } ${isTarget ? (isCommandValid ? "target-valid" : "target-invalid") : ""}`}
                style={{
                  left: `${x1 * 100}%`,
                  top: `${y1 * 100}%`,
                  width: `${(x2 - x1) * 100}%`,
                  height: `${(y2 - y1) * 100}%`,
                }}
                title={region.note ? `${region.label}: ${region.note}` : region.label}
              >
                {showExpanded && (
                  <span className="vx-region-label">
                    {region.label}
                    {isTarget ? (isCommandValid ? " ★" : " ✕") : ""}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {compact && (
        <button
          type="button"
          className="vx-mini-btn"
          aria-expanded={expanded}
          aria-controls="vx-ref-controls"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? "Collapse" : "Inspect Refs"}
        </button>
      )}

      {showExpanded && (
        <div id="vx-ref-controls" className="vx-expanded-controls">
          <div className="vx-overlay-toggles">
            <label className="vx-toggle">
              <input
                type="checkbox"
                checked={showLanes}
                onChange={(e) => setShowLanes(e.target.checked)}
              />
              <span>Lanes</span>
            </label>
            <label className="vx-toggle">
              <input
                type="checkbox"
                checked={showBridges}
                onChange={(e) => setShowBridges(e.target.checked)}
              />
              <span>Bridges</span>
            </label>
            <label className="vx-toggle">
              <input
                type="checkbox"
                checked={showTowers}
                onChange={(e) => setShowTowers(e.target.checked)}
              />
              <span>Towers</span>
            </label>
          </div>
          <p className="vx-ref-note">
            Reference regions only (720×1600 manual Stage 1 bounds) — not auto-detected.
          </p>
        </div>
      )}
    </div>
  );
}
