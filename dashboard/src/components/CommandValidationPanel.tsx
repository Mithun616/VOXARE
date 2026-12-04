import type { CommandParseResponse, ValidationEvaluation } from "../types/dashboard";

interface CommandValidationPanelProps {
  parsedCommand: CommandParseResponse | null;
  evaluation: ValidationEvaluation;
  correctionConfirmed: boolean;
  onConfirmCorrection: () => void;
}

export function CommandValidationPanel({
  parsedCommand,
  evaluation,
  correctionConfirmed,
  onConfirmCorrection,
}: CommandValidationPanelProps) {
  const badgeClass = !evaluation.hasCommand
    ? "is-waiting"
    : evaluation.statusLabel === "NEEDS CONFIRMATION"
      ? "is-warn"
      : evaluation.isValid
        ? "is-valid"
        : "is-invalid";

  return (
    <section className="vx-panel" aria-labelledby="vx-validation-heading">
      <div className="vx-panel-header">
        <div className="vx-panel-heading">
          <h2 id="vx-validation-heading" className="vx-panel-title">Command &amp; Intent</h2>
          <span className="vx-tag vx-tag-purple">Deterministic Parser</span>
        </div>
        <span className={`vx-validation-badge ${badgeClass}`} role="status" aria-live="polite">
          {evaluation.statusLabel}
        </span>
      </div>

      <div className="vx-validation-rows">
        <div className="vx-val-item">
          <span className="vx-field-label">Original Recognized Transcript</span>
          <p className="vx-val-value">
            {parsedCommand?.original_transcript
              ? `“${parsedCommand.original_transcript}”`
              : "Waiting for voice input..."}
          </p>
        </div>

        {parsedCommand?.proposed_transcript && (
          <div className="vx-val-item vx-correction-box">
            <div className="vx-correction-head">
              <span className="vx-field-label">Proposed Safe Correction</span>
              {parsedCommand.confirmation_required && !correctionConfirmed && (
                <button
                  type="button"
                  className="vx-confirm-btn"
                  onClick={onConfirmCorrection}
                >
                  Confirm Interpretation
                </button>
              )}
              {correctionConfirmed && <span className="vx-confirmed-pill">Confirmed</span>}
            </div>
            <p className="vx-val-value">&ldquo;{parsedCommand.proposed_transcript}&rdquo;</p>
            {parsedCommand.corrections.map((c, i) => (
              <p key={i} className="vx-val-reason">
                {c.original_phrase} → {c.proposed_phrase} ({c.reason})
              </p>
            ))}
          </div>
        )}

        {parsedCommand && parsedCommand.actions.length > 0 && (
          <div className="vx-val-item">
            <span className="vx-field-label">
              Parsed Action(s) ({parsedCommand.status}
              {parsedCommand.asr_confidence !== null
                ? ` • ASR ${Math.round(parsedCommand.asr_confidence * 100)}%`
                : ""}
              )
            </span>
            <div className="vx-actions-list">
              {parsedCommand.actions.map((act, idx) => (
                <div key={idx} className="vx-action-chip">
                  <span>
                    <strong>{act.action}</strong>
                    {act.card ? ` • ${act.card}` : ""}
                    {act.target_phrase ? ` → ${act.target_phrase}` : ""}
                  </span>
                  <span className="vx-action-conf">
                    {act.target_type}/{act.target_side} ({Math.round(act.confidence * 100)}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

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
          <span className="vx-field-label">Advisory Preview (Not Executed)</span>
          <p className="vx-val-suggested">{evaluation.suggestedAction}</p>
          <p className="vx-val-reason">{evaluation.reason}</p>
        </div>
      </div>
    </section>
  );
}
