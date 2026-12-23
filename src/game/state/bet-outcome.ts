import { pocketOrder, type RouletteVariant } from "../../../shared/roulette.ts";
import type { PlacedBetChip } from "./board-bets.ts";
import type { ChipOwner } from "./chip-model.ts";
import { planSettlement } from "./roulette-settlement.ts";

/** win は収支がプラス、partial は一部でも戻るがプラスではない、lose は何も戻らない。 */
export type BetOutcome = {
  pocket: number;
  returned: number;
  net: number;
  result: "win" | "partial" | "lose";
};

/**
 * 番号ごとに「その番号が出たら、いくら戻るか」を出す。自分のBETがなければ null。
 * 戻る額は、本番の精算と同じ計画(`planSettlement`)から作る。
 */
export function betOutcomes(
  bets: readonly PlacedBetChip[],
  owner: ChipOwner,
  variant: RouletteVariant,
) {
  const own = bets.filter((chip) => chip.owner === owner);
  if (!own.length) return null;
  const sum = (coins: readonly { amount: number }[]) =>
    coins.reduce((total, coin) => total + coin.amount, 0);
  const total = sum(own);
  const outcomes: BetOutcome[] = [...pocketOrder(variant)]
    .sort((a, b) => a - b)
    .map((pocket) => {
      const returned = planSettlement(own, pocket, variant)
        .winning.flatMap((winning) => winning.players)
        .reduce((value, player) => value + player.amount + sum(player.stake), 0);
      const net = returned - total;
      return { pocket, returned, net, result: net > 0 ? "win" : returned ? "partial" : "lose" };
    });
  const amounts = new Map<string, number>();
  for (const chip of own) amounts.set(chip.betId, (amounts.get(chip.betId) ?? 0) + chip.amount);
  return {
    total,
    outcomes,
    bets: [...amounts].map(([betId, amount]) => ({ betId, amount })),
    winCount: outcomes.filter((outcome) => outcome.result === "win").length,
    maxNet: Math.max(...outcomes.map((outcome) => outcome.net)),
  };
}
