import type { RoomSnapshot } from "../../../../../shared/protocol.ts";
import type {
  SplenderGemAsset,
  SplenderPublicPlayer,
  SplenderPublicState,
} from "../../../../../shared/games/splender-roulette/splender-roulette.ts";
import { purseTotal } from "../../../../../shared/games/common/chip-purse.ts";
import {
  CHIP_PLAYER_NUMBERS,
  type ChipOwner,
} from "../../../../../shared/games/common/state/chip-model.ts";
import type { SettlementPlan } from "../../../../../shared/games/common/state/roulette-settlement.ts";

/** 精算表の1行。賭けていない人は、bet・back・change が null。 */
export type PayoutSummaryRow = {
  owner: ChipOwner;
  name: string;
  self: boolean;
  asset: "coin" | SplenderGemAsset;
  bet: number | null;
  back: number | null;
  change: number | null;
  holding: number;
};

/** 自分の行を先頭にして、ほかの人は席の順に並べる。 */
function arrange(rows: PayoutSummaryRow[]): PayoutSummaryRow[] {
  return rows.sort(
    (a, b) =>
      Number(b.self) - Number(a.self) ||
      CHIP_PLAYER_NUMBERS[a.owner] - CHIP_PLAYER_NUMBERS[b.owner],
  );
}

/** 賭けと戻りの合計から、1行にする増減の列を作る。 */
function amounts(total: { bet: number; back: number } | undefined) {
  return total
    ? { bet: total.bet, back: total.back, change: total.back - total.bet }
    : { bet: null, back: null, change: null };
}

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

export function splenderPayoutRows({
  settlements,
  players,
  self,
}: {
  settlements: SplenderPublicState["settlements"];
  players: readonly SplenderPublicPlayer[];
  self: ChipOwner;
}): PayoutSummaryRow[] {
  return arrange(
    players.map((player) => {
      const own = settlements.filter((item) => item.owner === player.id);
      // BET後は資産の種類が固定されるので、1人の賭けは同じ資産になる。
      const asset = own[0]?.asset ?? "coin";
      const total = own.length
        ? {
            bet: own.reduce((sum, item) => sum + item.stake, 0),
            back: own.reduce((sum, item) => sum + item.payout, 0),
          }
        : undefined;
      return {
        owner: player.id,
        name: player.name,
        self: player.id === self,
        asset,
        ...amounts(total),
        holding: asset === "coin" ? purseTotal(player.balance.coin) : player.balance[asset],
      };
    }),
  );
}

/** ROULETTE で、精算表を出すかどうか。BLUFF は専用の結果発表があり、プラクティスはコインが動かない。 */
export function showsPayoutSummary({
  mode,
  practicing,
}: {
  mode: NonNullable<RoomSnapshot["room"]>["settings"]["mode"] | undefined;
  practicing: boolean;
}): boolean {
  return mode !== "bluff" && !practicing;
}

/** 表示する数。コインは桁区切り、宝石は個数。 */
export function summaryAmount(asset: PayoutSummaryRow["asset"], value: number): string {
  return `${value.toLocaleString("ja-JP")}${asset === "coin" ? "" : "個"}`;
}

/** 今回の増減の表示と、色分けの種類。 */
export function summaryChange(row: Pick<PayoutSummaryRow, "asset" | "change">) {
  const { asset, change } = row;
  if (change === null) return { text: "BETなし", tone: "none" as const };
  if (change === 0) return { text: "±0", tone: "none" as const };
  return change > 0
    ? { text: `▲ +${summaryAmount(asset, change)}`, tone: "win" as const }
    : { text: `▼ −${summaryAmount(asset, -change)}`, tone: "lose" as const };
}
