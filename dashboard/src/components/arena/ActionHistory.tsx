import type { ArenaActionRecord } from "../../types/dashboard";

interface ActionHistoryProps {
  isMockMode: boolean;
  records: ArenaActionRecord[];
}

export function ActionHistory({ isMockMode, records }: ActionHistoryProps) {
  const orderedRecords = [...records].sort((a, b) => b.action_id - a.action_id).slice(0, 4);

  return (
    <div className="vx-arena-history-strip" aria-label="Arena action history">
      <div className="vx-history-strip-head">
        <span className="vx-field-label">
          {isMockMode ? "Mock Arena Action Log" : "Advisory Policy Log"}
        </span>
        <span className="vx-count-chip">{records.length}</span>
      </div>
      {orderedRecords.length > 0 ? (
        <ul className="vx-history-compact-list">
          {orderedRecords.map((entry) => (
            <li key={entry.action_id} className="vx-history-compact-item">
              <span className="vx-history-id">#{entry.action_id}</span>
              <span className="vx-history-detail">
                {entry.card ?? entry.status}
                {entry.target_type !== "unknown"
                  ? ` → ${entry.target_side} ${entry.target_type}`
                  : ""}
              </span>
              <span
                className={`vx-history-status ${
                  entry.status === "executed_mock" || entry.status === "executed"
                    ? "is-ok"
                    : "is-adv"
                }`}
              >
                {entry.status}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="vx-history-empty">
          {isMockMode
            ? "No simulated actions yet. Validated commands execute in Mock Arena only."
            : "Advisory Only: recommendations are not executed and never touch live Clash Royale."}
        </p>
      )}
    </div>
  );
}
