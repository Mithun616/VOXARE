import type { ActivityEvent } from "../types/dashboard";

interface ActivityLogProps {
  events: ActivityEvent[];
}

export function ActivityLog({ events }: ActivityLogProps) {
  return (
    <section className="vx-panel" aria-labelledby="vx-activity-heading">
      <div className="vx-panel-header">
        <div className="vx-panel-heading">
          <h2 id="vx-activity-heading" className="vx-panel-title">Activity Log</h2>
          <span className="vx-tag vx-tag-muted">Session Events</span>
        </div>
        <span className="vx-count-chip">{events.length}</span>
      </div>

      <ul className="vx-log-list" aria-live="polite" aria-label="Recent activity events">
        {events.slice(0, 8).map((event) => (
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
