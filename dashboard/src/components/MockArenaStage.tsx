import { useState } from "react";
import type {
  BackendStatus,
  ExecutionMode,
  ExecutionOutcome,
  MockArenaState,
  ReferenceRegion,
  SampleScenario,
  ValidationEvaluation,
} from "../types/dashboard";
import { BattlefieldPanel } from "./BattlefieldPanel";
import { ActionHistory } from "./arena/ActionHistory";
import { ArenaBattlefield } from "./arena/ArenaBattlefield";
import { CardHand } from "./arena/CardHand";
import { ElixirBar } from "./arena/ElixirBar";

interface MockArenaStageProps {
  executionMode: ExecutionMode;
  backendStatus: BackendStatus;
  arenaState: MockArenaState | null;
  activeScenario: SampleScenario;
  displayScenario: SampleScenario;
  regions: ReferenceRegion[];
  validation: ValidationEvaluation;
  executionOutcome: ExecutionOutcome | null;
  showRegionOverlays: boolean;
  animatingActionId: number | null;
  scenarios: SampleScenario[];
  onSelectScenario: (scenarioId: string) => void;
  onResetArena: () => void;
}

type StageSurface = "arena" | "screenshot";

export function MockArenaStage({
  executionMode,
  backendStatus,
  arenaState,
  activeScenario,
  displayScenario,
  regions,
  validation,
  executionOutcome,
  showRegionOverlays,
  animatingActionId,
  scenarios,
  onSelectScenario,
  onResetArena,
}: MockArenaStageProps) {
  const [surface, setSurface] = useState<StageSurface>("arena");
  const [selectedSlotCard, setSelectedSlotCard] = useState<string | null>(null);

  const isMockMode = executionMode === "mock_arena";
  const isLiveMockConnected = isMockMode && arenaState !== null && backendStatus === "connected";

  // Check if the currently parsed command fails due to elixir cost vs current elixir
  const requestedCardObj = displayScenario.cards.find(
    (c) => c.name.toLowerCase() === validation.cardName.toLowerCase()
  );
  const requiredCost = requestedCardObj ? requestedCardObj.elixirCost : null;

  const historyRecords = isMockMode
    ? (arenaState?.action_history ?? [])
    : (executionOutcome?.records ?? []);

  return (
    <section className="vx-arena-stage" aria-labelledby="vx-arena-heading">
      <div className="vx-stage-topbar">
        <div className="vx-stage-title-group">
          <h2 id="vx-arena-heading" className="vx-stage-title">
            {isMockMode ? "VOXARE Mock Arena" : "Advisory Reference Arena"}
          </h2>
          <span
            className={`vx-tag ${
              isLiveMockConnected ? "vx-tag-green" : isMockMode ? "vx-tag-muted" : "vx-tag-blue"
            }`}
          >
            {isLiveMockConnected
              ? "In-Memory Backend State"
              : isMockMode
                ? backendStatus === "connected"
                  ? "Arena State Unavailable (Restart Backend)"
                  : "Offline Placeholder (Backend Disconnected)"
                : "Read-Only Sample Reference"}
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
          <ArenaBattlefield
            isMockMode={isMockMode}
            isLiveMockConnected={isLiveMockConnected}
            arenaState={arenaState}
            validation={validation}
            executionOutcome={executionOutcome}
            showRegionOverlays={showRegionOverlays}
            animatingActionId={animatingActionId}
          />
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
        <div className="vx-hud-tray">
          <ElixirBar
            elixir={displayScenario.elixir}
            maxElixir={displayScenario.maxElixir}
            isMockArena={isLiveMockConnected}
            requiredCost={requiredCost}
          />
          <CardHand
            scenarioId={displayScenario.id}
            cards={displayScenario.cards}
            nextCard={displayScenario.nextCard}
            elixir={displayScenario.elixir}
            activeCardName={validation.cardName}
            selectedSlotCard={selectedSlotCard}
            isMockArena={isLiveMockConnected}
            onSelectCard={setSelectedSlotCard}
          />
        </div>

        <ActionHistory isMockMode={isMockMode} records={historyRecords} />
      </div>
    </section>
  );
}
