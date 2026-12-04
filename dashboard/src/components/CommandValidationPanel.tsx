import type {
  CommandParseResponse,
  ExecutionMode,
  ExecutionOutcome,
  ValidationEvaluation,
} from "../types/dashboard";

interface CommandValidationPanelProps {
  parsedCommand: CommandParseResponse | null;
  evaluation: ValidationEvaluation;
  executionMode: ExecutionMode;
  executionOutcome: ExecutionOutcome | null;
  pipelineError: string | null;
  correctionConfirmed: boolean;
  isBusy: boolean;
  onConfirmCorrection: () => void;
}

export function CommandValidationPanel({
  parsedCommand,
  evaluation,
  executionMode,
  executionOutcome,
  pipelineError,
  correctionConfirmed,
  isBusy,
  onConfirmCorrection,
}: CommandValidationPanelProps) {
  let displayStatus: string = evaluation.statusLabel;
  let badgeClass = !evaluation.hasCommand
    ? "is-waiting"
    : evaluation.statusLabel === "NEEDS CONFIRMATION"
      ? "is-warn"
      : evaluation.isValid
        ? "is-valid"
        : "is-invalid";

  if (executionOutcome) {
    if (executionOutcome.executed) {
      displayStatus = "EXECUTED (MOCK ARENA)";
      badgeClass = "is-valid";
    } else if (executionOutcome.blocked_by_safety_policy) {
      displayStatus = "ADVISORY ONLY (READ-ONLY)";
      badgeClass = "is-warn";
    } else if (executionOutcome.decision.confirmation_required) {
      displayStatus = "NEEDS CONFIRMATION";
      badgeClass = "is-warn";
    } else if (!executionOutcome.decision.valid) {
      displayStatus = "REJECTED";
      badgeClass = "is-invalid";
    }
  } else if (parsedCommand && executionMode === "mock_arena") {
    if (parsedCommand.status === "ambiguous" || parsedCommand.status === "unrecognized") {
      displayStatus = parsedCommand.status === "ambiguous" ? "AMBIGUOUS (BLOCKED)" : "UNRECOGNIZED";
      badgeClass = "is-invalid";
    } else if (parsedCommand.confirmation_required) {
      displayStatus = "NEEDS CONFIRMATION";
      badgeClass = "is-warn";
    } else if (evaluation.isValid) {
      displayStatus = "AWAITING CONFIRMATION";
      badgeClass = "is-warn";
    } else {
      displayStatus = "INVALID COMMAND";
      badgeClass = "is-invalid";
    }
  }

  const primaryAction = parsedCommand?.actions[0];
  const canConfirmMockExecute =
    executionMode === "mock_arena" &&
    parsedCommand !== null &&
    parsedCommand.status !== "ambiguous" &&
    parsedCommand.status !== "unrecognized" &&
    !executionOutcome?.executed &&
    (parsedCommand.confirmation_required || evaluation.isValid);

  return (
    <section className="vx-panel" aria-labelledby="vx-validation-heading">
      <div className="vx-panel-header">
        <div className="vx-panel-heading">
          <h2 id="vx-validation-heading" className="vx-panel-title">
            Command &amp; Validation
          </h2>
          <span className="vx-tag vx-tag-muted">
            {executionMode === "mock_arena" ? "Mock Arena" : "Advisory Only"}
          </span>
        </div>
        <span className={`vx-validation-badge ${badgeClass}`} role="status" aria-live="polite">
          {displayStatus}
        </span>
      </div>

      <div className="vx-validation-rows">
        {parsedCommand && (parsedCommand.proposed_transcript || canConfirmMockExecute) && (
          <div className="vx-val-item vx-correction-box">
            <div className="vx-correction-head">
              <span className="vx-field-label">
                {parsedCommand.proposed_transcript
                  ? "Proposed Safe Correction"
                  : "Mock Arena Execution Gate"}
              </span>
              {canConfirmMockExecute && (
                <button
                  type="button"
                  className="vx-confirm-btn"
                  onClick={onConfirmCorrection}
                  disabled={isBusy}
                >
                  {parsedCommand.confirmation_required
                    ? "Confirm Interpretation"
                    : "Confirm & Execute"}
                </button>
              )}
              {correctionConfirmed && executionOutcome?.executed && (
                <span className="vx-confirmed-pill">Executed</span>
              )}
            </div>
            {parsedCommand.proposed_transcript && (
              <p className="vx-val-value">&ldquo;{parsedCommand.proposed_transcript}&rdquo;</p>
            )}
            {parsedCommand.corrections.map((c, i) => (
              <p key={i} className="vx-val-reason">
                {c.original_phrase} → {c.proposed_phrase} ({c.reason})
              </p>
            ))}
          </div>
        )}

        <div className="vx-entity-grid" aria-label="Parsed command breakdown">
          <div className="vx-val-item">
            <span className="vx-field-label">Card</span>
            <p className="vx-val-value">{evaluation.hasCommand ? evaluation.cardName : "--"}</p>
          </div>
          <div className="vx-val-item">
            <span className="vx-field-label">Action</span>
            <p className="vx-val-value">{primaryAction ? primaryAction.action : "--"}</p>
          </div>
          <div className="vx-val-item">
            <span className="vx-field-label">Lane / Side</span>
            <p className="vx-val-value">
              {primaryAction ? primaryAction.target_side : "--"}
            </p>
          </div>
          <div className="vx-val-item">
            <span className="vx-field-label">Location</span>
            <p className="vx-val-value">{evaluation.hasCommand ? evaluation.targetLabel : "--"}</p>
          </div>
        </div>

        {parsedCommand && parsedCommand.actions.length > 1 && (
          <div className="vx-val-item">
            <span className="vx-field-label">
              Queued Actions ({parsedCommand.actions.length})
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

        <div
          className={`vx-val-item vx-suggested-box ${
            executionOutcome?.executed
              ? "is-outcome-ok"
              : executionOutcome && !executionOutcome.decision.valid
                ? "is-outcome-err"
                : ""
          }`}
        >
          <span className="vx-field-label">
            {executionOutcome
              ? executionOutcome.executed
                ? "Mock Arena Execution"
                : executionOutcome.blocked_by_safety_policy
                  ? "Advisory Only (Not Executed)"
                  : "Validation Rejection Reason"
              : "Execution & Safety Feedback"}
          </span>
          <p className="vx-val-suggested">
            {executionOutcome ? executionOutcome.message : evaluation.suggestedAction}
          </p>
          <p className="vx-val-reason">
            {executionOutcome ? executionOutcome.decision.overall_reason : evaluation.reason}
          </p>
          {pipelineError && (
            <p className="vx-val-reason vx-error-inline" role="alert">
              Pipeline sync error: {pipelineError}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
