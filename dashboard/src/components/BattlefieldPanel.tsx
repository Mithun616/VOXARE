import { useState } from "react";
import type { ReferenceRegion, SampleScenario } from "../types/dashboard";

interface BattlefieldPanelProps {
  scenario: SampleScenario;
  scenarios: SampleScenario[];
  regions: ReferenceRegion[];
  highlightedRegionId: string;
  isCommandValid: boolean;
  onSelectScenario: (scenarioId: string) => void;
}

export function BattlefieldPanel({
  scenario,
  scenarios,
  regions,
  highlightedRegionId,
  isCommandValid,
  onSelectScenario,
}: BattlefieldPanelProps) {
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

  return (
    <section className="vx-panel vx-battlefield-panel">
      <div className="vx-panel-header">
        <div>
          <h2 className="vx-panel-title">Battlefield Panel</h2>
          <span className="vx-tag vx-tag-cyan">
            Reference Annotations Only — Not Automatic CV Detection
          </span>
        </div>

        <select
          className="vx-select"
          aria-label="Select sample screenshot"
          value={scenario.id}
          onChange={(e) => onSelectScenario(e.target.value)}
        >
          {scenarios.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      <div className="vx-overlay-toggles">
        <label className="vx-toggle">
          <input
            type="checkbox"
            checked={showLanes}
            onChange={(e) => setShowLanes(e.target.checked)}
          />
          <span>Lanes (Ref)</span>
        </label>
        <label className="vx-toggle">
          <input
            type="checkbox"
            checked={showBridges}
            onChange={(e) => setShowBridges(e.target.checked)}
          />
          <span>Bridges &amp; River (Ref)</span>
        </label>
        <label className="vx-toggle">
          <input
            type="checkbox"
            checked={showTowers}
            onChange={(e) => setShowTowers(e.target.checked)}
          />
          <span>Tower Regions (Ref)</span>
        </label>
      </div>

      <div className="vx-arena-frame">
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
                  <span className="vx-region-label">
                    {region.label}
                    {isTarget ? (isCommandValid ? " ★ TARGET" : " ✕ TARGET") : ""}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <p className="vx-panel-footnote">
        <strong>Screenshot Note:</strong> {scenario.notes} Coordinates shown are Stage 1 manual
        reference overlays (720×1600 normalized).
      </p>
    </section>
  );
}
