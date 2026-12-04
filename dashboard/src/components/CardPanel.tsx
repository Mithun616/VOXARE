import type { SampleScenario } from "../types/dashboard";

interface CardPanelProps {
  scenario: SampleScenario;
  activeCardName: string;
}

export function CardPanel({ scenario, activeCardName }: CardPanelProps) {
  const elixirPercent = Math.round((scenario.elixir / scenario.maxElixir) * 100);
  const pips = Array.from({ length: scenario.maxElixir }, (_, index) => index < scenario.elixir);

  return (
    <section className="vx-panel">
      <div className="vx-panel-header">
        <div>
          <h2 className="vx-panel-title">Card &amp; Elixir Panel</h2>
          <span className="vx-tag vx-tag-warn">
            Sample Screenshot Data — Not Live OCR / Card Recognition
          </span>
        </div>
        <span className="vx-next-card">
          Next: <strong>{scenario.nextCard.name}</strong> ({scenario.nextCard.elixirCost})
        </span>
      </div>

      <div className="vx-elixir-box">
        <div className="vx-elixir-head">
          <span className="vx-field-label">Sample Elixir Available</span>
          <span className="vx-elixir-value">
            {scenario.elixir} / {scenario.maxElixir}
          </span>
        </div>
        <div className="vx-elixir-pips" role="progressbar" aria-valuenow={elixirPercent} aria-valuemin={0} aria-valuemax={100}>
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
                <span className="vx-card-slot">Slot {card.slotIndex}</span>
                <span className="vx-card-cost">{card.elixirCost}</span>
              </div>
              <div className="vx-card-name">{card.name}</div>
              <div className="vx-card-meta">
                <span>{card.category}</span>
                <span>{affordable ? "Affordable" : "Low Elixir"}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
