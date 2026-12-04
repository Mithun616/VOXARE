import type { ValidationEvaluation } from "../types/dashboard";

interface CommandValidationPanelProps {
  evaluation: ValidationEvaluation;
}

export function CommandValidationPanel({ evaluation }: CommandValidationPanelProps) {
  return (
    <section className="vx-panel">
      <div className="vx-panel-header">
        <div>
          <h2 className="vx-panel-title">Command Validation Panel</h2>
          <span className="vx-tag vx-tag-warn">
            Simulated Results Only — No Live Game Control
          </span>
        </div>
        <span
          className={`vx-validation-badge ${
            evaluation.isValid ? "is-valid" : "is-invalid"
          }`}
        >
          {evaluation.statusLabel}
        </span>
      </div>

      <div className="vx-validation-rows">
        <div className="vx-val-item">
          <span className="vx-field-label">Example Command</span>
          <p className="vx-val-value">&ldquo;{evaluation.commandText}&rdquo;</p>
        </div>

        <div className="vx-val-split">
          <div className="vx-val-item">
            <span className="vx-field-label">Requested Card</span>
            <p className="vx-val-value">{evaluation.cardName}</p>
          </div>
          <div className="vx-val-item">
            <span className="vx-field-label">Target Reference Region</span>
            <p className="vx-val-value">{evaluation.targetLabel}</p>
          </div>
        </div>

        <div className="vx-val-item">
          <span className="vx-field-label">Validation Explanation</span>
          <p className="vx-val-reason">{evaluation.reason}</p>
        </div>

        <div className="vx-val-item vx-suggested-box">
          <span className="vx-field-label">Suggested Action (Advisory Simulation)</span>
          <p className="vx-val-suggested">{evaluation.suggestedAction}</p>
        </div>
      </div>
    </section>
  );
}
