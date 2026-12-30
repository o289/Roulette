import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import { costLabel } from "./splender-action-panel.tsx";
import { SplenderCardFace } from "./splender-card-face.tsx";
import type { DiscountUpgrade, ReservedHand } from "./splender-hand-model.ts";
import { SplenderGemImage, SplenderStageDots } from "./splender-hand-parts.tsx";
import "../../styles/splender-hand.css";

/** 手番の画面の右の壁に置く「予約カード」と「割引強化」の欄。 */
export function SplenderReservedHand({
  hand,
  upgrade,
  onOpenCard,
  onOpenUpgrade,
}: {
  hand: ReservedHand;
  upgrade: DiscountUpgrade;
  onOpenCard(cardId: string): void;
  onOpenUpgrade(): void;
}) {
  return (
    <aside className="splender-hand" aria-label="手元">
      <section className="splender-hand-box splender-hand-reserved" aria-label="予約カード">
        <header>
          <h2>予約カード</h2>
          <span>{hand.count} / 3</span>
        </header>
        {hand.slots.map((slot, index) =>
          slot ? (
            <button
              key={slot.card.id}
              type="button"
              className="splender-hand-slot"
              aria-label={`予約カード${index + 1}を開く(${slot.note})`}
              onClick={() => onOpenCard(slot.card.id)}
            >
              <SplenderCardFace card={slot.card} alt={`予約カード${index + 1}`} />
              <span className="splender-hand-need">
                <small>割引後の支払い</small>
                {slot.gems.map(({ kind, count }) => (
                  <b key={kind}>
                    <SplenderGemImage kind={kind} label={GEM_CHIP_KINDS[kind].label} />
                    {count}
                  </b>
                ))}
                <em data-buyable={slot.buyable}>{slot.note}</em>
              </span>
            </button>
          ) : (
            <div key={index} className="splender-hand-slot">
              <span className="splender-hand-card" data-empty="true">
                空き
              </span>
            </div>
          ),
        )}
      </section>
      <button
        type="button"
        className="splender-hand-box splender-hand-upgrade"
        onClick={onOpenUpgrade}
      >
        <span className="splender-hand-line">
          <strong>割引強化</strong>
          <SplenderStageDots stage={upgrade.stage} />
        </span>
        <small>
          {upgrade.nextDiscount === null
            ? `カード1枚の割引 ${upgrade.discount}個`
            : `カード1枚の割引 ${upgrade.discount}個 → ${upgrade.nextDiscount}個`}
        </small>
        <span className="splender-hand-line">
          <span>{upgrade.price === null ? "" : costLabel(upgrade.price)}</span>
          <em data-buyable={!upgrade.reason}>
            {upgrade.reason ? upgrade.reason.split(" ― ").at(-1) : "強化できます ›"}
          </em>
        </span>
      </button>
    </aside>
  );
}
