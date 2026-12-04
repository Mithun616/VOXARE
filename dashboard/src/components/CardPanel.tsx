import type { SampleScenario } from "../types/dashboard";

interface CardPanelProps {
  scenario: SampleScenario;
  activeCardName: string;
  isMockArena?: boolean;
}

export function CardPanel({ scenario, activeCardName, isMockArena = false }: CardPanelProps) {
  const elixirPercent = Math.round((scenario.elixir / scenario.maxElixir) * 100);
  const wholePips = Math.floor(scenario.elixir);
  const pips = Array.from({ length: scenario.maxElixir }, (_, index) => index < wholePips);
  const badgeLabel = isMockArena ? "Mock Arena" : "Sample Data";
  const elixirTitle = isMockArena ? "Mock Arena Elixir" : "Sample Elixir";

  return (
    <div className="vx-cards-block">
      <div className="vx-elixir-box">
        <div className="vx-elixir-head">
          <span className="vx-field-label">{elixirTitle}</span>
          <span className="vx-elixir-value">
            {scenario.elixir}/{scenario.maxElixir}
          </span>
        </div>
        <div
          className="vx-elixir-pips"
          role="progressbar"
          aria-label={elixirTitle}
          aria-valuenow={elixirPercent}
          aria-valuetext={`${scenario.elixir} of ${scenario.maxElixir} ${elixirTitle.toLowerCase()}`}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          {pips.map((filled, idx) => (
            <span key={idx} className={`vx-elixir-pip ${filled ? "filled" : ""}`} />
          ))}
        </div>
      </div>

      <div className="vx-cards-grid">
        {scenario.cards.map((card) => {
          const isSelected = card.name.toLowerCase() === activeCardName.toLowerCase();
          const affordable = scenario.elixir >= card.elixirCost;
          return (
            <div
              key={`${scenario.id}-slot-${card.slotIndex}`}
              className={`vx-card-tile ${isSelected ? "is-selected" : ""} ${
                !affordable ? "is-expensive" : ""
              }`}
            >
              <div className="vx-card-top">
                <span className="vx-card-name">{card.name}</span>
                <span className="vx-card-cost">{card.elixirCost}</span>
              </div>
              <div className="vx-card-meta">
                <span>{card.category}</span>
                <span>{affordable ? "Ready" : "Low"}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="vx-next-row">
        <span className={`vx-tag ${isMockArena ? "vx-tag-cyan" : "vx-tag-warn"}`}>
          {badgeLabel}
        </span>
        <span className="vx-next-card">
          Next: <strong>{scenario.nextCard.name}</strong> ({scenario.nextCard.elixirCost})
        </span>
      </div>
    </div>
  );
}
