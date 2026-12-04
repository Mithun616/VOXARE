import type { ArenaActionRecord } from "../../types/dashboard";

interface LaneZoneProps {
  label: string;
  side: "left" | "right";
  highlightState?: "" | "zone-valid" | "zone-warn" | "zone-invalid" | "zone-executed";
  pendingCardName?: string;
  deployedTokens?: ArenaActionRecord[];
}

export function LaneZone({
  label,
  side,
  highlightState = "",
  pendingCardName,
  deployedTokens = [],
}: LaneZoneProps) {
  return (
    <div className={`vx-lane-corridor is-${side} ${highlightState}`}>
      <span className="vx-zone-title">{label}</span>
      {pendingCardName && highlightState && (
        <span className="vx-zone-callout">{pendingCardName}</span>
      )}
      {deployedTokens.length > 0 && (
        <div className="vx-zone-tokens">
          {deployedTokens.map((t) => (
            <span key={t.action_id} className="vx-deployed-token">
              {t.card} ({t.card_cost})
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
