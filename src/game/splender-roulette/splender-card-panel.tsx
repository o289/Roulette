import type { SplenderPublicPlayer } from "../../../shared/splender-roulette.ts";
import { CARD_GEM_ORDER, type CardFace, type CardLevel } from "./card-artwork.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import {
  SplenderActionPanel,
  SplenderBalanceLine,
  SplenderGemMark,
} from "./splender-action-panel.tsx";
import {
  splenderCardPayment,
  splenderReservation,
  type CardGemPayment,
} from "./splender-card-payment.ts";

type PlayerPanel = { player: SplenderPublicPlayer; onReturn(): void; onReserve(): void };
const coinsLabel = (coins: number | null) =>
  coins === null ? "—" : `${coins.toLocaleString("ja-JP")} コイン`;

export function SplenderCardPanel({
  card,
  player,
  payment,
  setPayment,
  onBuy,
  onReserve,
  onReturn,
}: PlayerPanel & {
  card: CardFace;
  payment: CardGemPayment;
  setPayment(payment: CardGemPayment): void;
  onBuy(): void;
}) {
  const purchase = splenderCardPayment(card, player, payment);
  const reservation = splenderReservation(card.level, player);
  const discounts = purchase.rows.filter(({ base, needed }) => base > needed);
  return (
    <SplenderActionPanel
      name="market"
      title="カードを購入・予約"
      subtitle={`市場のカード Lv${card.level}`}
      onReturn={onReturn}
    >
      <div className="splender-ui-card-summary">
        <div className="splender-ui-card-miniature">
          <b>{card.points}</b>
          <SplenderGemMark kind={card.discount} />
          <ul aria-label="カードの費用">
            {CARD_GEM_ORDER.filter((kind) => (card.gemCost[kind] ?? 0) > 0).map((kind) => (
              <li key={kind}>
                <SplenderGemMark kind={kind} />
                {card.gemCost[kind]}
              </li>
            ))}
          </ul>
          <span>Lv{card.level}</span>
        </div>
        <div>
          <b>
            Lv{card.level} ・ {card.points}点
          </b>
          <p>ボーナス {GEM_CHIP_KINDS[card.discount].label}</p>
          {discounts.length > 0 && (
            <p>
              割引{" "}
              {discounts
                .map(({ kind, base, needed }) => `${GEM_CHIP_KINDS[kind].label}−${base - needed}`)
                .join("、")}{" "}
              を反映済み
            </p>
          )}
        </div>
      </div>
      <SplenderBalanceLine balance={player.balance} />
      <div className="splender-ui-payment" aria-label="支払う宝石">
        <p>支払う宝石</p>
        {purchase.rows
          .filter(({ base }) => base > 0)
          .map(({ kind, needed, available, maximum, paid, missing }) => {
            const label = GEM_CHIP_KINDS[kind].label;
            return (
              <div className="splender-ui-payment-row" key={kind}>
                <span>
                  <SplenderGemMark kind={kind} />
                  {label}
                </span>
                <span>必要 {needed}</span>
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
                <span className={missing > 0 ? "splender-ui-reason" : undefined}>
                  {missing > 0 ? `不足${missing}→万能` : `保有 ${available}`}
                </span>
              </div>
            );
          })}
        <div className="splender-ui-payment-row splender-ui-wild-payment">
          <span>
            <SplenderGemMark kind="wild" />
            万能で補う
          </span>
          <b>{purchase.wild}個</b>
          <span>保有 {player.balance.wild}</span>
        </div>
      </div>
      <div className="splender-ui-money">
        <span>購入費</span>
        <b>{coinsLabel(purchase.cost)}</b>
      </div>
      <div className="splender-ui-money">
        <span>購入後の残高</span>
        <span>{coinsLabel(purchase.coinsAfter)}</span>
      </div>
      <button
        type="button"
        className="splender-ui-button splender-ui-primary"
        disabled={!!purchase.reason}
        onClick={onBuy}
      >
        購入する
      </button>
      {purchase.reason && (
        <p role="status" className="splender-ui-reason">
          {purchase.reason}
        </p>
      )}
      <button
        type="button"
        className="splender-ui-button"
        disabled={!!reservation.reason}
        onClick={onReserve}
      >
        予約する ・ {coinsLabel(reservation.cost)}
      </button>
      {reservation.reason && (
        <p role="status" className="splender-ui-reason">
          {reservation.reason}
        </p>
      )}
    </SplenderActionPanel>
  );
}

export function SplenderDeckPanel({
  level,
  player,
  onReturn,
  onReserve,
}: PlayerPanel & { level: CardLevel }) {
  const reservation = splenderReservation(level, player);
  return (
    <SplenderActionPanel
      name="market"
      title="山札を予約"
      subtitle={`Lv${level} の山札`}
      onReturn={onReturn}
    >
      <div className="splender-ui-deck-preview">
        {[0, 1, 2].map((slot) => (
          <div
            key={slot}
            className="splender-ui-card-miniature"
            data-empty={slot >= reservation.count}
          >
            {slot < reservation.count ? "予約済み" : slot === reservation.count ? "今回" : "空き"}
          </div>
        ))}
        <p>
          予約 {reservation.count}/3 → <b>{Math.min(3, reservation.count + 1)}/3</b>
          <br />
          山札の1枚を予約します
        </p>
      </div>
      <SplenderBalanceLine balance={player.balance} />
      <div className="splender-ui-money">
        <span>予約費(Lv{level})</span>
        <b>{coinsLabel(reservation.cost)}</b>
      </div>
      <div className="splender-ui-money">
        <span>予約後の残高</span>
        <span>{coinsLabel(reservation.coinsAfter)}</span>
      </div>
      <button
        type="button"
        className="splender-ui-button splender-ui-primary"
        disabled={!!reservation.reason}
        onClick={onReserve}
      >
        山札(Lv{level})を予約する
      </button>
      {reservation.reason ? (
        <p role="status" className="splender-ui-reason">
          {reservation.reason}
        </p>
      ) : (
        reservation.count === 2 && (
          <p className="splender-ui-reason">予約は最大3枚です。これで上限になります</p>
        )
      )}
    </SplenderActionPanel>
  );
}

export function ReservedCardDetails({
  card,
  player,
  payment,
  setPayment,
  onBuy,
}: Omit<PlayerPanel, "onReserve" | "onReturn"> & {
  card: CardFace;
  payment: CardGemPayment;
  setPayment(payment: CardGemPayment): void;
  onBuy(): void;
}) {
  const quote = splenderCardPayment(card, player, payment, true);
  return (
    <div className="splender-table-controls">
      <span>
        Lv{card.level} · {card.points}pt · 割引 {GEM_CHIP_KINDS[card.discount].label} · 0コイン
      </span>
      {quote.rows
        .filter(({ base }) => base > 0)
        .map(({ kind, base, needed, maximum, paid }) => (
          <label key={kind}>
            {GEM_CHIP_KINDS[kind].label} {base} → {needed}
            {needed > 0 && (
              <input
                type="number"
                min={0}
                max={maximum}
                aria-label={GEM_CHIP_KINDS[kind].label + "で支払う個数"}
                value={paid}
                onChange={(event) => setPayment({ ...payment, [kind]: Number(event.target.value) })}
              />
            )}
          </label>
        ))}
      <span>万能宝石 {quote.wild}個</span>
      <button type="button" disabled={!!quote.reason} onClick={onBuy}>
        購入
      </button>
      {quote.reason && <span role="status">{quote.reason}</span>}
    </div>
  );
}
