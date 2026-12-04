import type { ArenaActionRecord } from "../../types/dashboard";

interface TowerNodeProps {
  label: string;
  towerType: "king" | "princess";
  owner: "opponent" | "player";
  destroyed?: boolean;
  highlightState?: "" | "zone-valid" | "zone-warn" | "zone-invalid" | "zone-executed";
  deployedTokens?: ArenaActionRecord[];
}

export function TowerNode({
  label,
  towerType,
  owner,
  destroyed = false,
  highlightState = "",
  deployedTokens = [],
}: TowerNodeProps) {
  return (
    <div
      className={`vx-tower-node ${owner === "player" ? "is-player-tower" : "is-opponent-tower"} ${
        towerType === "king" ? "is-king" : "is-princess"
      } ${destroyed ? "is-destroyed" : "is-intact"} ${highlightState}`}
      aria-label={`${label}: ${destroyed ? "Destroyed" : "Intact"}`}
    >
      <div className="vx-tower-emblem" aria-hidden="true">
        {towerType === "king" ? "K" : "P"}
      </div>
      <span className="vx-tower-role">{label}</span>
      <span className="vx-tower-state">{destroyed ? "Destroyed" : "Intact"}</span>
      {deployedTokens.length > 0 && (
        <div className="vx-zone-tokens">
          {deployedTokens.map((t) => (
            <span key={t.action_id} className="vx-deployed-token">
              {t.card}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
