import {
  CHIP_PLAYER_NUMBERS,
  type ChipOwner,
} from "../../../../../shared/games/common/state/chip-model.ts";

/** 精算表の1行。賭けていない人は、bet・back・change が null。 */
export type PayoutSummaryRow = {
  owner: ChipOwner;
  name: string;
  self: boolean;
  /** "coin" はコイン。ほかは、ゲームが持つ資産の名前(個数で数える)。 */
  asset: string;
  bet: number | null;
  back: number | null;
  change: number | null;
  holding: number;
};

/** 自分の行を先頭にして、ほかの人は席の順に並べる。 */
export function arrange(rows: PayoutSummaryRow[]): PayoutSummaryRow[] {
  return rows.sort(
    (a, b) =>
      Number(b.self) - Number(a.self) ||
      CHIP_PLAYER_NUMBERS[a.owner] - CHIP_PLAYER_NUMBERS[b.owner],
  );
}

/** 賭けと戻りの合計から、1行にする増減の列を作る。 */
export function amounts(total: { bet: number; back: number } | undefined) {
  return total
    ? { bet: total.bet, back: total.back, change: total.back - total.bet }
    : { bet: null, back: null, change: null };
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
