import { bonusValue, numberValue } from "../../../../shared/games/grand-seven/cards.ts";
import type { GrandSevenHand } from "../../../../shared/games/grand-seven/protocol.ts";
import { MAX_BALANCE, SEVEN_TARGET } from "../../../../shared/games/grand-seven/rules.ts";

/** 数字と加算の合計に、×2 を掛けた値。ディーラーの合計(要件77)。 */
export function dealerTotal(hand: Pick<GrandSevenHand, "numbers" | "bonuses" | "double">) {
  let sum = 0;
  for (const { face } of hand.numbers) sum += numberValue(face)!;
  for (const { face } of hand.bonuses) sum += bonusValue(face)!;
  return sum * (hand.double ? 2 : 1);
}

/** プレイヤーの配当倍率。GRAND SEVEN なら、さらに2倍(要件27)。 */
export function multiplierOf(hand: Pick<GrandSevenHand, "numbers" | "bonuses" | "double">) {
  return dealerTotal(hand) * (hand.numbers.length >= SEVEN_TARGET ? 2 : 1);
}

/** 確定BETと今の倍率から出す配当額。所持の上限を超えない。 */
export function payoutOf(player: Parameters<typeof multiplierOf>[0] & { bet: number }) {
  return Math.min(MAX_BALANCE, player.bet * multiplierOf(player));
}
