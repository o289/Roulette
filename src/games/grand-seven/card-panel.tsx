import { bonusValue, numberValue } from "../../../shared/games/grand-seven/cards.ts";
import type { GrandSevenCard } from "../../../shared/games/grand-seven/cards.ts";
import type {
  GrandSevenDealer,
  GrandSevenPublicPlayer,
} from "../../../shared/games/grand-seven/protocol.ts";
import { formatChips } from "./chip-format.ts";

function Card({ card, bust = false }: { card: GrandSevenCard; bust?: boolean }) {
  const number = numberValue(card.face);
  const bonus = bonusValue(card.face);
  const second = card.face === "second";
  const label =
    number !== null
      ? String(number)
      : bonus !== null
        ? `+${bonus}`
        : second
          ? "SECOND CHANCE"
          : "×2";
  return (
    <span
      className={`gs-card${number === null ? " gs-card-bonus" : ""}${second ? " gs-card-second" : ""}${bust ? " gs-card-bust" : ""}`}
      data-number={number ?? undefined}
    >
      {label}
    </span>
  );
}

/** 数字、裏の札、加算、×2、SECOND CHANCE、バーストの原因の順に並べる。 */
function Cards({ hand }: { hand: GrandSevenPublicPlayer | GrandSevenDealer }) {
  return (
    <div className="gs-cards">
      {hand.numbers.map((card) => (
        <Card key={card.id} card={card} />
      ))}
      {"hole" in hand && hand.hole && <span className="gs-card gs-card-back">?</span>}
      {hand.bonuses.map((card) => (
        <Card key={card.id} card={card} />
      ))}
      {hand.double && <Card card={hand.double} />}
      {hand.secondChance && <Card card={hand.secondChance} />}
      {hand.bustCard && <Card card={hand.bustCard} bust />}
    </div>
  );
}

/** 自分の手札と、倍率と配当額。 */
export function HandPanel({ player }: { player: GrandSevenPublicPlayer }) {
  return (
    <section className="gs-box gs-hand" aria-label="自分の手札">
      <p>
        あなたの手札 <b>{player.multiplier}倍</b>
        <span>配当額 {formatChips(player.payout)}</span>
      </p>
      <Cards hand={player} />
    </section>
  );
}

/** ディーラーのカードと合計。裏の札がある間は、見えている合計に「?」を付ける。 */
export function DealerPanel({ dealer }: { dealer: GrandSevenDealer }) {
  return (
    <section className="gs-box gs-dealer" aria-label="ディーラー">
      <p>
        ディーラー{" "}
        <b>
          {dealer.total}
          {dealer.hole && " + ?"}
        </b>
        {dealer.status === "bust" && <span>BUST</span>}
        {dealer.status === "grandSeven" && <span>GRAND SEVEN</span>}
      </p>
      <Cards hand={dealer} />
    </section>
  );
}
