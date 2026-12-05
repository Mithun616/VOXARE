import { useState } from "react";
import type {
  CommandParseResponse,
  ExecutionMode,
  ExecutionOutcome,
  ValidationEvaluation,
} from "../types/dashboard";

interface CommandValidationPanelProps {
  parsedCommand: CommandParseResponse | null;
  confirmedCommand: string | null;
  alternatives: string[];
  evaluation: ValidationEvaluation;
  executionMode: ExecutionMode;
  executionOutcome: ExecutionOutcome | null;
  pipelineError: string | null;
  recoveryAnnouncement: string | null;
  asrLatencyMs: number | null;
  parseLatencyMs: number | null;
  correctionConfirmed: boolean;
  isBusy: boolean;
  onConfirmCorrection: () => void;
  onApplyEdit: (editedTranscript: string) => void;
  onRepeatCommand: () => void;
  onRejectCommand: () => void;
  onSelectAlternative: (altTranscript: string) => void;
}

export function CommandValidationPanel({
  parsedCommand,
  confirmedCommand,
  alternatives,
  evaluation,
  executionMode,
  executionOutcome,
  pipelineError,
  recoveryAnnouncement,
  asrLatencyMs,
  parseLatencyMs,
  correctionConfirmed,
  isBusy,
  onConfirmCorrection,
  onApplyEdit,
  onRepeatCommand,
  onRejectCommand,
  onSelectAlternative,
}: CommandValidationPanelProps) {
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState("");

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

  const showRecoveryBar = parsedCommand !== null && !executionOutcome?.executed;

  const openEditor = () => {
    setEditDraft(suggestedText ?? parsedCommand?.original_transcript ?? "");
    setEditing(true);
  };

  const handleSubmitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = editDraft.trim();
    if (!cleaned) return;
    setEditing(false);
    onApplyEdit(cleaned);
  };

  const stageLatency = executionOutcome?.stage_latency_ms;
  const arenaStepLatency =
    stageLatency !== undefined && stageLatency !== null
      ? Number((stageLatency.validate_ms + stageLatency.execute_ms).toFixed(1))
      : null;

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

      <div className="vx-sr-live" role="status" aria-live="polite">
        {recoveryAnnouncement ?? ""}
      </div>

      {parsedCommand && (suggestedText || canConfirmMockExecute || showRecoveryBar) && (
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

          {editing ? (
            <form className="vx-edit-cmd-form" onSubmit={handleSubmitEdit}>
              <label className="vx-field-label" htmlFor="vx-edit-command-input">
                Edit Command
              </label>
              <input
                id="vx-edit-command-input"
                type="text"
                className="vx-text-input"
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                maxLength={500}
              />
              <div className="vx-recovery-actions">
                <button type="submit" className="vx-confirm-btn" disabled={!editDraft.trim() || isBusy}>
                  Apply Edit
                </button>
                <button
                  type="button"
                  className="vx-reset-btn"
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="vx-recovery-actions" role="group" aria-label="Command recovery actions">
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
              {showRecoveryBar && (
                <>
                  <button
                    type="button"
                    className="vx-reset-btn"
                    onClick={openEditor}
                    disabled={isBusy}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="vx-reset-btn"
                    onClick={onRepeatCommand}
                    disabled={isBusy}
                  >
                    Repeat
                  </button>
                  <button
                    type="button"
                    className="vx-reset-btn"
                    onClick={onRejectCommand}
                    disabled={isBusy}
                  >
                    Reject
                  </button>
                </>
              )}
            </div>
          )}

          {correctionConfirmed && executionOutcome?.executed && (
            <span className="vx-confirmed-pill">Executed (Simulated Mock Arena)</span>
          )}
        </div>
      )}

      {alternatives.length > 0 && !executionOutcome?.executed && (
        <div className="vx-alternatives-box" aria-label="Top recognition alternatives">
          <span className="vx-field-label">Top Browser Alternatives (Click to Use)</span>
          <div className="vx-alt-buttons">
            {alternatives.map((alt) => (
              <button
                key={alt}
                type="button"
                className="vx-alt-pick-btn"
                onClick={() => onSelectAlternative(alt)}
                disabled={isBusy}
                aria-label={`Use alternative: ${alt}`}
              >
                {alt}
              </button>
            ))}
          </div>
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
          <p className="vx-val-value">{evaluation.hasCommand ? evaluation.cardName : "Awaiting card"}</p>
        </div>
        <div className="vx-entity-cell">
          <span className="vx-field-label">Action</span>
          <p className="vx-val-value">{primaryAction ? primaryAction.action : "Awaiting action"}</p>
        </div>
        <div className="vx-entity-cell">
          <span className="vx-field-label">Lane / Side</span>
          <p className="vx-val-value">{primaryAction ? primaryAction.target_side : "Unspecified"}</p>
        </div>
        <div className="vx-entity-cell">
          <span className="vx-field-label">Location</span>
          <p className="vx-val-value">{evaluation.hasCommand ? evaluation.targetLabel : "Awaiting target"}</p>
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
          {(asrLatencyMs !== null || parseLatencyMs !== null || arenaStepLatency !== null) && (
            <p className="vx-latency-strip" aria-label="Per-stage pipeline latency">
              Latency — ASR: {asrLatencyMs !== null ? `${asrLatencyMs.toFixed(0)} ms` : "Not run"} •{" "}
              Parse: {parseLatencyMs !== null ? `${parseLatencyMs.toFixed(1)} ms` : "Not run"} •{" "}
              Validate &amp; Arena: {arenaStepLatency !== null ? `${arenaStepLatency.toFixed(1)} ms` : "Pending confirm"}
            </p>
          )}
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
