interface ElixirBarProps {
  elixir: number;
  maxElixir: number;
  isMockArena: boolean;
  requiredCost?: number | null;
}

export function ElixirBar({
  elixir,
  maxElixir,
  isMockArena,
  requiredCost = null,
}: ElixirBarProps) {
  const elixirPercent = Math.round((elixir / maxElixir) * 100);
  const wholePips = Math.floor(elixir);
  const pips = Array.from({ length: maxElixir }, (_, index) => index < wholePips);
  const title = isMockArena ? "Mock Arena Elixir" : "Sample Elixir";
  const deficit =
    requiredCost !== null && requiredCost > elixir
      ? Number((requiredCost - elixir).toFixed(1))
      : null;

  return (
    <div className="vx-elixir-panel">
      <div className="vx-elixir-head">
        <span className="vx-field-label">{title}</span>
        <div className="vx-elixir-readout">
          {deficit !== null && (
            <span className="vx-elixir-deficit">Insufficient (+{deficit} needed)</span>
          )}
          <span className="vx-elixir-value">
            {elixir}/{maxElixir}
          </span>
        </div>
      </div>
      <div
        className="vx-elixir-pips"
        role="progressbar"
        aria-label={title}
        aria-valuenow={elixirPercent}
        aria-valuetext={`${elixir} of ${maxElixir} ${title.toLowerCase()}`}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {pips.map((filled, idx) => (
          <span key={idx} className={`vx-elixir-pip ${filled ? "filled" : ""}`} />
        ))}
      </div>
    </div>
  );
}
