import type { ArenaActionRecord } from "../../types/dashboard";

interface BridgePadProps {
  label: string;
  side: "left" | "right";
  highlightState?: "" | "zone-valid" | "zone-warn" | "zone-invalid" | "zone-executed";
  deployedTokens?: ArenaActionRecord[];
}

export function BridgePad({
  label,
  side,
  highlightState = "",
  deployedTokens = [],
}: BridgePadProps) {
  return (
    <div className={`vx-bridge-pad is-${side} ${highlightState}`}>
      <span className="vx-bridge-label">{label}</span>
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
