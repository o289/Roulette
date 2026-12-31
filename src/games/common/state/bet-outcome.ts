import { pocketOrder, type RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import { getBoardBet } from "../../../../shared/games/common/board/board-model.ts";
import type { PlacedBetChip } from "../../../../shared/games/common/state/board-bets.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import {
  planSettlement,
  type SettlementPlan,
} from "../../../../shared/games/common/state/roulette-settlement.ts";

/** win は収支がプラス、partial は一部でも戻るがプラスではない、lose は何も戻らない。 */
export type BetOutcome = {
  pocket: number;
  returned: number;
  net: number;
  result: "win" | "partial" | "lose";
};

/**
 * 番号ごとに「その番号が出たら、いくら戻るか」を出す。自分のBETがなければ null。
 * 戻る額は、本番の精算と同じ計画から作る。配当のルールが違うゲームは `plan` を渡す。
 */
export function betOutcomes<T extends PlacedBetChip>(
  bets: readonly T[],
  owner: ChipOwner,
  variant: RouletteVariant,
  plan: (own: readonly T[], pocket: number) => SettlementPlan = (own, pocket) =>
    planSettlement(own, pocket, variant),
) {
  const own = bets.filter((chip) => chip.owner === owner);
  if (!own.length) return null;
  const sum = (coins: readonly { amount: number }[]) =>
    coins.reduce((total, coin) => total + coin.amount, 0);
  const total = sum(own);
  const returnedBy = (chips: readonly T[], pocket: number) =>
    plan(chips, pocket)
      .winning.flatMap((winning) => winning.players)
      .reduce((value, player) => value + player.amount + sum(player.stake), 0);
  const outcomes: BetOutcome[] = [...pocketOrder(variant)]
    .sort((a, b) => a - b)
    .map((pocket) => {
      const returned = returnedBy(own, pocket);
      const net = returned - total;
      return { pocket, returned, net, result: net > 0 ? "win" : returned ? "partial" : "lose" };
    });
  const placed = new Map<string, T[]>();
  for (const chip of own) placed.set(chip.betId, [...(placed.get(chip.betId) ?? []), chip]);
  return {
    total,
    outcomes,
    // 倍率(元金を含む)も、同じ精算の計画に、そのBETだけを通して求める。
    bets: [...placed].map(([betId, chips]) => {
      const amount = sum(chips);
      const pocket = getBoardBet(betId, variant)!.numbers[0];
      return { betId, amount, multiplier: returnedBy(chips, pocket) / amount };
    }),
    winCount: outcomes.filter((outcome) => outcome.result === "win").length,
    maxNet: Math.max(...outcomes.map((outcome) => outcome.net)),
  };
}
