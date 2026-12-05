import type {
  ArenaActionRecord,
  ExecutionOutcome,
  MockArenaState,
  ValidationEvaluation,
} from "../../types/dashboard";
import { BridgePad } from "./BridgePad";
import { LaneZone } from "./LaneZone";
import { TowerNode } from "./TowerNode";

interface ArenaBattlefieldProps {
  isMockMode: boolean;
  isLiveMockConnected: boolean;
  arenaState: MockArenaState | null;
  validation: ValidationEvaluation;
  executionOutcome: ExecutionOutcome | null;
  showRegionOverlays: boolean;
  animatingActionId: number | null;
}

type ZoneId =
  | "left_bridge"
  | "right_bridge"
  | "left_lane"
  | "right_lane"
  | "river"
  | "opp_left_princess"
  | "opp_right_princess"
  | "player_king";

function mapRecordToZone(targetType: string, targetSide: string): ZoneId {
  if (targetType === "bridge" && targetSide === "right") return "right_bridge";
  if (targetType === "bridge") return "left_bridge";
  if (targetType === "lane" && targetSide === "right") return "right_lane";
  if (targetType === "lane") return "left_lane";
  if (targetType === "tower" && targetSide === "left") return "opp_left_princess";
  if (targetType === "tower" && targetSide === "right") return "opp_right_princess";
  if (targetType === "tower" && targetSide === "center") return "player_king";
  return "river";
}

export function ArenaBattlefield({
  isMockMode,
  isLiveMockConnected,
  arenaState,
  validation,
  executionOutcome,
  showRegionOverlays,
  animatingActionId,
}: ArenaBattlefieldProps) {
  const oppLeftDown = isLiveMockConnected ? arenaState?.enemy_left_princess_down ?? false : false;
  const oppRightDown = isLiveMockConnected ? arenaState?.enemy_right_princess_down ?? true : true;

  const recentDeployments: ArenaActionRecord[] = (arenaState?.action_history ?? [])
    .filter((rec) => (rec.status === "executed_mock" || rec.status === "executed") && rec.card)
    .slice(0, 6);

  const tokensInZone = (zoneId: ZoneId) =>
    recentDeployments.filter((d) => mapRecordToZone(d.target_type, d.target_side) === zoneId);

  const highlightState = (
    zoneId: ZoneId
  ): "" | "zone-valid" | "zone-warn" | "zone-invalid" | "zone-executed" => {
    if (!showRegionOverlays || validation.targetRegionId !== zoneId) return "";
    if (executionOutcome?.executed && animatingActionId !== null) {
      return "zone-executed";
    }
    if (
      validation.statusLabel === "NEEDS CONFIRMATION" ||
      executionOutcome?.decision.confirmation_required
    ) {
      return "zone-warn";
    }
    if (executionOutcome && !executionOutcome.decision.valid) {
      return "zone-invalid";
    }
    return validation.isValid ? "zone-valid" : "zone-invalid";
  };

  const destroyedNotes: string[] = [];
  if (oppLeftDown) destroyedNotes.push("Enemy Left Princess Tower destroyed");
  if (oppRightDown) destroyedNotes.push("Enemy Right Princess Tower destroyed");

  let statusFooter = !isMockMode
    ? "Advisory Only — real Clash Royale is read-only and never automated."
    : !isLiveMockConnected
      ? "Mock Arena offline/unclear — displaying static reference hand & towers (connect backend to simulate)."
      : destroyedNotes.length > 0
        ? `Mock Arena ready (${destroyedNotes.join(", ")} — destroyed lane opens pocket/King Tower path).`
        : "Mock Arena ready — speak your command to deploy cards.";

  if (executionOutcome) {
    statusFooter = executionOutcome.message;
  } else if (validation.hasCommand) {
    statusFooter = `Target: ${validation.cardName} → ${validation.targetLabel} (${validation.statusLabel})`;
  }

  return (
    <div
      className={`vx-tactical-board ${animatingActionId !== null ? "is-animating-deploy" : ""}`}
      role="region"
      aria-label={
        isMockMode
          ? "VOXARE Mock Arena tactical battlefield"
          : "Read-only sample battlefield layout"
      }
    >
      <div className="vx-board-half is-opponent">
        <div className="vx-half-label">Opponent Territory</div>
        <div className="vx-towers-row is-top">
          <TowerNode
            label="Opp. Left Princess"
            towerType="princess"
            owner="opponent"
            destroyed={oppLeftDown}
            highlightState={highlightState("opp_left_princess")}
            deployedTokens={tokensInZone("opp_left_princess")}
          />
          <TowerNode
            label="Opp. King Tower"
            towerType="king"
            owner="opponent"
            destroyed={false}
          />
          <TowerNode
            label="Opp. Right Princess"
            towerType="princess"
            owner="opponent"
            destroyed={oppRightDown}
            highlightState={highlightState("opp_right_princess")}
            deployedTokens={tokensInZone("opp_right_princess")}
          />
        </div>
      </div>

      <div className="vx-lanes-layer">
        <LaneZone
          label="Left Lane"
          side="left"
          highlightState={highlightState("left_lane")}
          pendingCardName={validation.hasCommand ? validation.cardName : undefined}
          deployedTokens={tokensInZone("left_lane")}
        />

        <div className={`vx-river-strip ${highlightState("river")}`}>
          <BridgePad
            label="Left Bridge"
            side="left"
            highlightState={highlightState("left_bridge")}
            deployedTokens={tokensInZone("left_bridge")}
          />

          <span className="vx-river-name">River</span>

          <BridgePad
            label="Right Bridge"
            side="right"
            highlightState={highlightState("right_bridge")}
            deployedTokens={tokensInZone("right_bridge")}
          />
        </div>

        <LaneZone
          label="Right Lane"
          side="right"
          highlightState={highlightState("right_lane")}
          pendingCardName={validation.hasCommand ? validation.cardName : undefined}
          deployedTokens={tokensInZone("right_lane")}
        />
      </div>

      <div className="vx-board-half is-player">
        <div className="vx-towers-row is-bottom">
          <TowerNode label="Player Left Princess" towerType="princess" owner="player" />
          <TowerNode
            label="Player King Tower"
            towerType="king"
            owner="player"
            highlightState={highlightState("player_king")}
            deployedTokens={tokensInZone("player_king")}
          />
          <TowerNode label="Player Right Princess" towerType="princess" owner="player" />
        </div>
        <div className="vx-board-status-line" role="status" aria-live="polite">
          {statusFooter}
        </div>
      </div>
    </div>
  );
}
