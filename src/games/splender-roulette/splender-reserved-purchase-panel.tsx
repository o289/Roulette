import type { SplenderPublicPlayer } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardFace } from "../../../shared/games/splender-roulette/card-face.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import { SplenderActionPanel } from "./splender-action-panel.tsx";
import { SplenderCardFace } from "./splender-card-face.tsx";
import { splenderCardPayment, type CardGemPayment } from "./splender-card-payment.ts";
import { SplenderGemImage } from "./splender-hand-parts.tsx";
import "../../styles/splender-hand.css";

/** 予約カードの購入。予約済みなので、コインはかからない。 */
export function SplenderReservedPurchasePanel({
  card,
  player,
  payment,
  setPayment,
  onBuy,
  onReturn,
}: {
  card: CardFace;
  player: SplenderPublicPlayer;
  payment: CardGemPayment;
  setPayment(payment: CardGemPayment): void;
  onBuy(): void;
  onReturn(): void;
}) {
  const quote = splenderCardPayment(card, player, payment, true);
  return (
    <SplenderActionPanel
      name="hand"
      title="予約カードを購入"
      subtitle={`予約カード Lv${card.level} ・ ${card.points}点`}
      returnLabel="← 手元にもどる"
      onReturn={onReturn}
    >
      <div className="splender-hand-preview">
        <SplenderCardFace card={card} alt="選んだ予約カード" />
        <span>
          このカードの割引
          <SplenderGemImage kind={card.discount} label={GEM_CHIP_KINDS[card.discount].label} />
          {GEM_CHIP_KINDS[card.discount].label}
        </span>
      </div>
      <small className="splender-hand-note">支払う宝石(割引後の数)</small>
      {quote.rows
        .filter(({ needed }) => needed > 0)
        .map(({ kind, needed, available, maximum, paid, missing }) => {
          const { label } = GEM_CHIP_KINDS[kind];
          return (
            <div className="splender-hand-pay" key={kind}>
              <SplenderGemImage kind={kind} label={label} />
              <span>
                {label} <b>{needed}</b>
                <small>
                  所持 {available}
                  {missing > 0 ? `・不足${missing}は万能` : ""}
                </small>
              </span>
              <div className="splender-ui-stepper">
                <button
                  type="button"
                  aria-label={`${label}の支払いを減らす`}
                  disabled={paid <= 0}
                  onClick={() => setPayment({ ...payment, [kind]: paid - 1 })}
                >
                  −
                </button>
                <output aria-label={`${label}で支払う個数`}>{paid}</output>
                <button
                  type="button"
                  aria-label={`${label}の支払いを増やす`}
                  disabled={paid >= maximum}
                  onClick={() => setPayment({ ...payment, [kind]: paid + 1 })}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      <div className="splender-hand-pay">
        <SplenderGemImage kind="wild" label={GEM_CHIP_KINDS.wild.label} />
        <span>
          万能 <b>{quote.wild}</b>
          <small>所持 {player.balance.wild}</small>
        </span>
      </div>
      <p className="splender-hand-note" data-tone="ok">
        予約済みなので、コインはかかりません
      </p>
      <button
        type="button"
        className="splender-ui-button splender-ui-primary"
        disabled={!!quote.reason}
        onClick={onBuy}
      >
        購入する
      </button>
      {quote.reason && (
        <p role="status" className="splender-ui-reason">
          {quote.reason}
        </p>
      )}
      <p className="splender-hand-note">購入すると、この手番は終わります</p>
    </SplenderActionPanel>
  );
}
