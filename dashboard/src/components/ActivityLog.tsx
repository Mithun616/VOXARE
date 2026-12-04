import type { ActivityEvent } from "../types/dashboard";

interface ActivityLogProps {
  events: ActivityEvent[];
}

export function ActivityLog({ events }: ActivityLogProps) {
  return (
    <section className="vx-panel">
      <div className="vx-panel-header">
        <div>
          <h2 className="vx-panel-title">Activity Log</h2>
          <span className="vx-tag vx-tag-purple">Local Demonstration Events</span>
        </div>
        <span className="vx-count-chip">{events.length} events</span>
      </div>

      <ul className="vx-log-list">
        {events.map((event) => (
          <li key={event.id} className="vx-log-item">
            <span className="vx-log-time">{event.timestamp}</span>
            <span className={`vx-log-cat cat-${event.category}`}>{event.category}</span>
            <span className="vx-log-msg">{event.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
