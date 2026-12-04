import { useState } from "react";
import type {
  BackendStatus,
  ExecutionMode,
  MockArenaState,
  ReferenceRegion,
  SampleScenario,
  ValidationEvaluation,
} from "../types/dashboard";
import { BattlefieldPanel } from "./BattlefieldPanel";
import { CardPanel } from "./CardPanel";

interface MockArenaStageProps {
  executionMode: ExecutionMode;
  backendStatus: BackendStatus;
  arenaState: MockArenaState | null;
  activeScenario: SampleScenario;
  displayScenario: SampleScenario;
  regions: ReferenceRegion[];
  validation: ValidationEvaluation;
  showRegionOverlays: boolean;
  scenarios: SampleScenario[];
  onSelectScenario: (scenarioId: string) => void;
  onResetArena: () => void;
}

type StageSurface = "arena" | "screenshot";

function mapRecordToZone(
  targetType: string,
  targetSide: string
): "left_bridge" | "right_bridge" | "left_lane" | "right_lane" | "river" | "opp_left_princess" | "opp_right_princess" | "player_king" {
  if (targetType === "bridge" && targetSide === "right") return "right_bridge";
  if (targetType === "bridge") return "left_bridge";
  if (targetType === "lane" && targetSide === "right") return "right_lane";
  if (targetType === "lane") return "left_lane";
  if (targetType === "tower" && targetSide === "left") return "opp_left_princess";
  if (targetType === "tower" && targetSide === "right") return "opp_right_princess";
  if (targetType === "tower" && targetSide === "center") return "player_king";
  return "river";
}

export function MockArenaStage({
  executionMode,
  backendStatus,
  arenaState,
  activeScenario,
  displayScenario,
  regions,
  validation,
  showRegionOverlays,
  scenarios,
  onSelectScenario,
  onResetArena,
}: MockArenaStageProps) {
  const [surface, setSurface] = useState<StageSurface>("arena");
  const isMockMode = executionMode === "mock_arena";
  const isLiveMockConnected = isMockMode && arenaState !== null && backendStatus === "connected";

  const oppLeftDown = isLiveMockConnected ? arenaState.enemy_left_princess_down : false;
  const oppRightDown = isLiveMockConnected ? arenaState.enemy_right_princess_down : true;

  const recentDeployments = (arenaState?.action_history ?? [])
    .filter((rec) => rec.status === "executed" && rec.card)
    .slice(-4);

  const zoneHighlight = (zoneId: string) => {
    if (!showRegionOverlays || validation.targetRegionId !== zoneId) return "";
    if (validation.statusLabel === "NEEDS CONFIRMATION") return "zone-warn";
    return validation.isValid ? "zone-valid" : "zone-invalid";
  };

  return (
    <section className="vx-arena-stage" aria-labelledby="vx-arena-heading">
      <div className="vx-stage-topbar">
        <div className="vx-stage-title-group">
          <h2 id="vx-arena-heading" className="vx-stage-title">
            {isMockMode ? "VOXARE Mock Arena" : "Advisory Reference Arena"}
          </h2>
          <span
            className={`vx-tag ${
              isLiveMockConnected ? "vx-tag-cyan" : isMockMode ? "vx-tag-warn" : "vx-tag-purple"
            }`}
          >
            {isLiveMockConnected
              ? "Live Backend Mock State"
              : isMockMode
                ? "Offline Placeholder (Not Connected)"
                : "Read-Only Sample Ref"}
          </span>
        </div>

        <div className="vx-stage-actions">
          <div className="vx-surface-tabs" role="tablist" aria-label="Arena surface view">
            <button
              type="button"
              role="tab"
              aria-selected={surface === "arena"}
              className={`vx-surface-tab ${surface === "arena" ? "active" : ""}`}
              onClick={() => setSurface("arena")}
            >
              Tactical Arena
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={surface === "screenshot"}
              className={`vx-surface-tab ${surface === "screenshot" ? "active" : ""}`}
              onClick={() => setSurface("screenshot")}
            >
              Reference Frame
            </button>
          </div>

          {!isMockMode && (
            <select
              className="vx-select"
              aria-label="Select sample screenshot"
              value={activeScenario.id}
              onChange={(e) => onSelectScenario(e.target.value)}
            >
              {scenarios.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          )}

          {isMockMode && (
            <button
              type="button"
              className="vx-reset-btn"
              onClick={onResetArena}
              disabled={backendStatus !== "connected"}
            >
              Reset Arena
            </button>
          )}
        </div>
      </div>

      <div className="vx-stage-viewport">
        {surface === "arena" ? (
          <div
            className="vx-tactical-board"
            role="region"
            aria-label={
              isMockMode
                ? "VOXARE Mock Arena tactical battlefield"
                : "Read-only sample battlefield layout"
            }
          >
            <div className="vx-board-half is-opponent">
              <div className="vx-half-label">Opponent Half</div>

              <div className="vx-towers-row is-top">
                <div
                  className={`vx-tower-node ${oppLeftDown ? "is-destroyed" : "is-intact"} ${zoneHighlight(
                    "opp_left_princess"
                  )}`}
                >
                  <span className="vx-tower-role">Opp. Left Princess</span>
                  <span className="vx-tower-state">
                    {oppLeftDown ? "Destroyed" : "Intact"}
                  </span>
                </div>

                <div className="vx-tower-node is-king is-intact">
                  <span className="vx-tower-role">Opp. King Tower</span>
                  <span className="vx-tower-state">Intact (Not Live)</span>
                </div>

                <div
                  className={`vx-tower-node ${oppRightDown ? "is-destroyed" : "is-intact"} ${zoneHighlight(
                    "opp_right_princess"
                  )}`}
                >
                  <span className="vx-tower-role">Opp. Right Princess</span>
                  <span className="vx-tower-state">
                    {oppRightDown ? "Destroyed" : "Intact"}
                  </span>
                </div>
              </div>
            </div>

            <div className="vx-lanes-layer">
              <div
                className={`vx-lane-corridor is-left ${zoneHighlight("left_lane")}`}
              >
                <span className="vx-zone-title">Left Lane</span>
                {recentDeployments
                  .filter((d) => mapRecordToZone(d.target_type, d.target_side) === "left_lane")
                  .map((d) => (
                    <span key={d.action_id} className="vx-deployed-token">
                      {d.card} ({d.card_cost})
                    </span>
                  ))}
              </div>

              <div
                className={`vx-river-strip ${zoneHighlight("river")}`}
              >
                <div
                  className={`vx-bridge-pad is-left ${zoneHighlight("left_bridge")}`}
                >
                  <span className="vx-bridge-label">Left Bridge</span>
                  {recentDeployments
                    .filter(
                      (d) => mapRecordToZone(d.target_type, d.target_side) === "left_bridge"
                    )
                    .map((d) => (
                      <span key={d.action_id} className="vx-deployed-token">
                        {d.card}
                      </span>
                    ))}
                </div>

                <span className="vx-river-name">River Boundary</span>

                <div
                  className={`vx-bridge-pad is-right ${zoneHighlight("right_bridge")}`}
                >
                  <span className="vx-bridge-label">Right Bridge</span>
                  {recentDeployments
                    .filter(
                      (d) => mapRecordToZone(d.target_type, d.target_side) === "right_bridge"
                    )
                    .map((d) => (
                      <span key={d.action_id} className="vx-deployed-token">
                        {d.card}
                      </span>
                    ))}
                </div>
              </div>

              <div
                className={`vx-lane-corridor is-right ${zoneHighlight("right_lane")}`}
              >
                <span className="vx-zone-title">Right Lane</span>
                {recentDeployments
                  .filter((d) => mapRecordToZone(d.target_type, d.target_side) === "right_lane")
                  .map((d) => (
                    <span key={d.action_id} className="vx-deployed-token">
                      {d.card} ({d.card_cost})
                    </span>
                  ))}
              </div>
            </div>

            <div className="vx-board-half is-player">
              <div className="vx-towers-row is-bottom">
                <div className="vx-tower-node is-player-tower is-intact">
                  <span className="vx-tower-role">Player Left Princess</span>
                  <span className="vx-tower-state">Intact</span>
                </div>

                <div
                  className={`vx-tower-node is-king is-player-tower is-intact ${zoneHighlight(
                    "player_king"
                  )}`}
                >
                  <span className="vx-tower-role">Player King Tower</span>
                  <span className="vx-tower-state">Intact</span>
                </div>

                <div className="vx-tower-node is-player-tower is-intact">
                  <span className="vx-tower-role">Player Right Princess</span>
                  <span className="vx-tower-state">Intact</span>
                </div>
              </div>

              <div className="vx-half-label">
                {validation.hasCommand
                  ? `Target: ${validation.cardName} → ${validation.targetLabel} (${validation.statusLabel})`
                  : isMockMode
                    ? "Simulated Arena Active — Issue a voice command from the assistant sidebar"
                    : "Advisory Preview — Live Clash Royale is never automated"}
              </div>
            </div>
          </div>
        ) : (
          <div className="vx-reference-stage-wrap">
            <BattlefieldPanel
              scenario={displayScenario}
              regions={regions}
              highlightedRegionId={validation.targetRegionId}
              isCommandValid={validation.isValid}
              compact={false}
            />
          </div>
        )}
      </div>

      <div className="vx-stage-bottom-hud">
        <CardPanel
          scenario={displayScenario}
          activeCardName={validation.cardName}
          isMockArena={isLiveMockConnected}
        />

        <div className="vx-arena-history-strip" aria-label="Mock Arena execution history">
          <div className="vx-history-strip-head">
            <span className="vx-field-label">
              {isMockMode ? "Mock Arena Action Log" : "Advisory Policy Log"}
            </span>
            <span className="vx-count-chip">
              {arenaState ? arenaState.action_history.length : 0}
            </span>
          </div>
          {arenaState && arenaState.action_history.length > 0 ? (
            <ul className="vx-history-compact-list">
              {arenaState.action_history
                .slice(-3)
                .reverse()
                .map((entry) => (
                  <li key={entry.action_id} className="vx-history-compact-item">
                    <strong>#{entry.action_id}</strong> {entry.card ?? entry.status}
                    {entry.target_type !== "unknown"
                      ? ` → ${entry.target_side} ${entry.target_type}`
                      : ""}{" "}
                    <span className="vx-history-status">({entry.status})</span>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="vx-history-empty">
              {isMockMode
                ? "No simulated actions executed yet. Validated commands execute only inside this Mock Arena."
                : "Advisory Only mode active: recommendations are logged without mutating arena or game state."}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
