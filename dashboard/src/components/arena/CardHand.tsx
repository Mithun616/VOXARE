import type { SampleCard } from "../../types/dashboard";

interface CardHandProps {
  scenarioId: string;
  cards: SampleCard[];
  nextCard: SampleCard;
  elixir: number;
  activeCardName: string;
  selectedSlotCard: string | null;
  isMockArena: boolean;
  onSelectCard: (cardName: string | null) => void;
}

export function CardHand({
  scenarioId,
  cards,
  nextCard,
  elixir,
  activeCardName,
  selectedSlotCard,
  isMockArena,
  onSelectCard,
}: CardHandProps) {
  return (
    <div className="vx-hand-container">
      <div className="vx-cards-row" role="list" aria-label="Active 4-card hand">
        {cards.map((card) => {
          const isVoiceMatch = card.name.toLowerCase() === activeCardName.toLowerCase();
          const isInspectSelected =
            selectedSlotCard !== null &&
            card.name.toLowerCase() === selectedSlotCard.toLowerCase();
          const isHighlighted = isVoiceMatch || isInspectSelected;
          const affordable = elixir >= card.elixirCost;

          return (
            <div key={`${scenarioId}-slot-${card.slotIndex}`} role="listitem">
              <button
                type="button"
                className={`vx-card-tile ${isHighlighted ? "is-selected" : ""} ${
                  !affordable ? "is-expensive" : ""
                }`}
                aria-pressed={isInspectSelected}
                onClick={() => onSelectCard(isInspectSelected ? null : card.name)}
              >
                <div className="vx-card-top">
                  <span className="vx-card-name">{card.name}</span>
                  <span className="vx-card-cost">{card.elixirCost}</span>
                </div>
                <div className="vx-card-meta">
                  <span>{card.category}</span>
                  <span className={affordable ? "is-ready" : "is-short"}>
                    {affordable ? "Ready" : `Need +${card.elixirCost - Math.floor(elixir)}`}
                  </span>
                </div>
              </button>
            </div>
          );
        })}
      </div>

      <div className="vx-next-row">
        <span className={`vx-tag ${isMockArena ? "vx-tag-green" : "vx-tag-muted"}`}>
          {isMockArena ? "Mock Arena" : "Sample Data"}
        </span>
        <span className="vx-next-card">
          Next: <strong>{nextCard.name}</strong> ({nextCard.elixirCost})
        </span>
      </div>
    </div>
  );
}
