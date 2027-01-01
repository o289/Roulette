import { GEM_CHIP_ORDER } from "../../../shared/games/splender-roulette/gem-kinds.ts";
import type { SplenderPublicState } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";

const format = new Intl.NumberFormat("ja-JP");

/** 内訳の欄に出す行。コインは金額、宝石は種類ごとの個数(種類をまたいで足さない)。 */
export function summarizeSplenderBets(bets: Readonly<SplenderPublicState["bets"]>) {
  const sum = (asset: string) =>
    bets.reduce((total, bet) => total + (bet.asset === asset ? bet.amount : 0), 0);
  const coin = sum("coin");
  return [
    ...(coin ? [format.format(coin)] : []),
    ...GEM_CHIP_ORDER.flatMap((kind) => {
      const count = sum(kind);
      return count ? [`${GEM_CHIP_KINDS[kind].label} ${format.format(count)}個`] : [];
    }),
  ];
}
