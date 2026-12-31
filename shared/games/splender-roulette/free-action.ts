import { splenderBoardBet } from "./payout.ts";
import type { SplenderBet } from "./splender-roulette.ts";

/**
 * コインの当たりで、行動代がタダになる上限。`bets` は1人分のBET。
 * コインの賭けで、戻るコイン(賭け金を含む)が賭けた合計より多いときの、当たったマスに置いた合計。
 * それ以外は 0。
 */
export function freeActionLimit(
  bets: readonly Pick<SplenderBet, "betId" | "asset" | "amount">[],
  pocket: number | null,
) {
  if (pocket === null) return 0;
  let staked = 0;
  let hit = 0;
  let returned = 0;
  for (const { betId, asset, amount } of bets) {
    if (asset !== "coin") return 0;
    staked += amount;
    const bet = splenderBoardBet(betId)!;
    if (!bet.numbers.includes(pocket)) continue;
    hit += amount;
    returned += amount * (bet.multiplier + 1);
  }
  return returned > staked ? hit : 0;
}

/** 実際に払う行動代。上限以下なら 0、超えるなら全額。 */
export const actionCost = (price: number, freeLimit: number) => (price <= freeLimit ? 0 : price);
