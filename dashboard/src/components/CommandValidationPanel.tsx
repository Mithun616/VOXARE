import type { ValidationEvaluation } from "../types/dashboard";

interface CommandValidationPanelProps {
  evaluation: ValidationEvaluation;
}

export function CommandValidationPanel({ evaluation }: CommandValidationPanelProps) {
  const badgeClass = !evaluation.hasCommand
    ? "is-waiting"
    : evaluation.isValid
      ? "is-valid"
      : "is-invalid";

  return (
    <section className="vx-panel">
      <div className="vx-panel-header">
        <div className="vx-panel-heading">
          <h2 className="vx-panel-title">Command Validation</h2>
          <span className="vx-tag vx-tag-warn">Demo Preview</span>
        </div>
        <span className={`vx-validation-badge ${badgeClass}`}>{evaluation.statusLabel}</span>
      </div>

      <div className="vx-validation-rows">
        <div className="vx-val-item">
          <span className="vx-field-label">Recognised Command</span>
          <p className="vx-val-value">
            {evaluation.hasCommand ? `“${evaluation.commandText}”` : "Waiting for voice input..."}
          </p>
        </div>

        <div className="vx-val-split">
          <div className="vx-val-item">
            <span className="vx-field-label">Requested Card</span>
            <p className="vx-val-value">{evaluation.cardName}</p>
          </div>
          <div className="vx-val-item">
            <span className="vx-field-label">Target Region</span>
            <p className="vx-val-value">{evaluation.targetLabel}</p>
          </div>
        </div>

        <div className="vx-val-item vx-suggested-box">
          <span className="vx-field-label">Suggested Action &amp; Explanation</span>
          <p className="vx-val-suggested">{evaluation.suggestedAction}</p>
          <p className="vx-val-reason">{evaluation.reason}</p>
        </div>
      </div>
    </section>
  );
}
