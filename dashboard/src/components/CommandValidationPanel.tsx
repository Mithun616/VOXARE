import type {
  CommandParseResponse,
  ExecutionMode,
  ExecutionOutcome,
  ValidationEvaluation,
} from "../types/dashboard";

interface CommandValidationPanelProps {
  parsedCommand: CommandParseResponse | null;
  confirmedCommand: string | null;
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
  confirmedCommand,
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
      displayStatus = parsedCommand.status === "ambiguous" ? "NEEDS CONFIRMATION" : "UNRECOGNIZED";
      badgeClass = parsedCommand.status === "ambiguous" ? "is-warn" : "is-invalid";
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
  const suggestedText =
    parsedCommand?.suggested_interpretation ?? parsedCommand?.proposed_transcript ?? null;

  const hasCompleteDeployment =
    primaryAction !== undefined &&
    primaryAction.action !== "unknown" &&
    (primaryAction.action === "save_elixir" ||
      (primaryAction.card !== null &&
        primaryAction.target_type !== "unknown" &&
        primaryAction.target_side !== "unknown"));

  const canConfirmMockExecute =
    executionMode === "mock_arena" &&
    parsedCommand !== null &&
    parsedCommand.status !== "unrecognized" &&
    hasCompleteDeployment &&
    !executionOutcome?.executed &&
    (parsedCommand.confirmation_required || evaluation.isValid);

  return (
    <section className="vx-command-section" aria-labelledby="vx-validation-heading">
      <div className="vx-section-header">
        <h2 id="vx-validation-heading" className="vx-section-title">
          Interpretation &amp; Execution
        </h2>
        <span className={`vx-validation-badge ${badgeClass}`} role="status" aria-live="polite">
          {displayStatus}
        </span>
      </div>

      {parsedCommand && (suggestedText || canConfirmMockExecute) && (
        <div className="vx-correction-box">
          {suggestedText && (
            <div className="vx-correction-copy">
              <span className="vx-field-label">Suggested Interpretation</span>
              <p className="vx-val-value">&ldquo;{suggestedText}&rdquo;</p>
              {parsedCommand.corrections.map((c, i) => (
                <p key={i} className="vx-val-reason">
                  {c.original_phrase} → {c.proposed_phrase} ({c.reason})
                </p>
              ))}
            </div>
          )}

          {canConfirmMockExecute && (
            <button
              type="button"
              className="vx-confirm-btn vx-confirm-primary"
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
      )}

      {confirmedCommand && (
        <div className="vx-confirmed-command-box" aria-label="Confirmed command">
          <span className="vx-field-label">Confirmed Command</span>
          <p className="vx-val-value">&ldquo;{confirmedCommand}&rdquo;</p>
        </div>
      )}

      <div className="vx-entity-grid" aria-label="Parsed command breakdown">
        <div className="vx-entity-cell">
          <span className="vx-field-label">Card</span>
          <p className="vx-val-value">{evaluation.hasCommand ? evaluation.cardName : "--"}</p>
        </div>
        <div className="vx-entity-cell">
          <span className="vx-field-label">Action</span>
          <p className="vx-val-value">{primaryAction ? primaryAction.action : "--"}</p>
        </div>
        <div className="vx-entity-cell">
          <span className="vx-field-label">Lane / Side</span>
          <p className="vx-val-value">{primaryAction ? primaryAction.target_side : "--"}</p>
        </div>
        <div className="vx-entity-cell">
          <span className="vx-field-label">Location</span>
          <p className="vx-val-value">{evaluation.hasCommand ? evaluation.targetLabel : "--"}</p>
        </div>
      </div>

      {parsedCommand && parsedCommand.actions.length > 1 && (
        <div className="vx-multi-actions">
          <span className="vx-field-label">Queued ({parsedCommand.actions.length})</span>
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

      {(executionOutcome || pipelineError || evaluation.hasCommand) && (
        <div
          className={`vx-feedback-line ${
            executionOutcome?.executed
              ? "is-outcome-ok"
              : executionOutcome && !executionOutcome.decision.valid
                ? "is-outcome-err"
                : ""
          }`}
        >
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
      )}
    </section>
  );
}
