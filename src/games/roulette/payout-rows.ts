import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { SettlementPlan } from "../../../shared/games/common/state/roulette-settlement.ts";
import {
  amounts,
  arrange,
  type PayoutSummaryRow,
} from "../common/presentation/payout-summary/payout-summary-model.ts";

/** ROULETTE の精算表の行。 */
export function roulettePayoutRows({
  plan,
  players,
  self,
  holdings,
  name,
}: {
  plan: SettlementPlan;
  players: readonly ChipOwner[];
  self: ChipOwner;
  holdings: Partial<Record<ChipOwner, number>>;
  name: (owner: ChipOwner) => string;
}): PayoutSummaryRow[] {
  const totals = new Map<ChipOwner, { bet: number; back: number }>();
  const add = (owner: ChipOwner, bet: number, back: number) => {
    const total = totals.get(owner) ?? { bet: 0, back: 0 };
    totals.set(owner, { bet: total.bet + bet, back: total.back + back });
  };
  for (const { coins } of plan.losing) for (const coin of coins) add(coin.owner, coin.amount, 0);
  for (const { players: winners } of plan.winning)
    for (const { owner, stake, amount } of winners) {
      const bet = stake.reduce((sum, coin) => sum + coin.amount, 0);
      // 当たった賭けは、賭けたコインがそのまま戻り、そのうえに配当が付く。
      add(owner, bet, bet + amount);
    }
  return arrange(
    [...new Set([...players, ...totals.keys()])].map((owner) => ({
      owner,
      name: name(owner),
      self: owner === self,
      asset: "coin" as const,
      ...amounts(totals.get(owner)),
      holding: holdings[owner] ?? 0,
    })),
  );
}

/** ROULETTE で、精算表を出すかどうか。BLUFF は専用の結果発表があり、プラクティスはコインが動かない。 */
export function showsPayoutSummary({
  mode,
  practicing,
}: {
  mode: NonNullable<RouletteViewSnapshot["room"]>["settings"]["mode"] | undefined;
  practicing: boolean;
}): boolean {
  return mode !== "bluff" && !practicing;
}
