import { useState } from "react";
import type { ActivityEvent } from "../types/dashboard";

interface ActivityLogProps {
  events: ActivityEvent[];
}

export function ActivityLog({ events }: ActivityLogProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="vx-collapsible-section" aria-labelledby="vx-activity-heading">
      <button
        type="button"
        id="vx-activity-heading"
        className="vx-disclosure-btn"
        aria-expanded={expanded}
        aria-controls="vx-activity-list"
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span>Activity Log</span>
        <span className="vx-disclosure-meta">
          <span className="vx-count-chip">{events.length}</span>
          <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
        </span>
      </button>

      {expanded && (
        <ul
          id="vx-activity-list"
          className="vx-log-list"
          aria-live="polite"
          aria-label="Recent activity events"
        >
          {events.slice(0, 8).map((event) => (
            <li key={event.id} className="vx-log-item">
              <span className="vx-log-time">{event.timestamp}</span>
              <span className={`vx-log-cat cat-${event.category}`}>{event.category}</span>
              <span className="vx-log-msg">{event.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
