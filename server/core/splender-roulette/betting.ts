import { canPlaceVariantBet } from "../../../shared/game-modes/roulette-rules.ts";
import {
  GEM_BET_VALUE,
  SPLENDER_ASSETS,
  type SplenderAsset,
} from "../../../shared/splender-roulette.ts";
import {
  getBoardBet,
  type BetKind,
  type RouletteBet,
} from "../../../src/game/board/board-model.ts";
import type { ChipOwner } from "../../../src/game/state/chip-model.ts";

export type Balance = Record<SplenderAsset, bigint>;
export type Bet = {
  id: string;
  owner: ChipOwner;
  betId: string;
  asset: SplenderAsset;
  amount: bigint;
};
const OUTSIDE: ReadonlySet<BetKind> = new Set(["outside", "column", "dozen"]);
export const outsideBet = (bet: RouletteBet) => OUTSIDE.has(bet.type);
export const emptyBalance = (coins = 0n): Balance => ({
  coin: coins,
  ruby: 0n,
  sapphire: 0n,
  emerald: 0n,
  diamond: 0n,
  onyx: 0n,
  wild: 0n,
});

export function parseStake(value: unknown) {
  return typeof value === "string" && /^[1-9]\d*$/.test(value) ? BigInt(value) : null;
}

export function canAddBet(bets: readonly Bet[], candidate: Bet, balance: Balance) {
  const { owner, betId, amount, asset } = candidate;
  const definition = getBoardBet(betId, "jewelry");
  if (!definition || !SPLENDER_ASSETS.includes(asset) || amount <= 0n) return false;
  const outside = outsideBet(definition);
  if (outside && asset === "wild") return false;
  if (!canPlaceVariantBet(bets, owner, betId, "jewelry")) return false;
  if (
    bets.some(
      (bet) =>
        bet.asset !== asset ||
        (outside && bet.betId !== betId && outsideBet(getBoardBet(bet.betId, "jewelry")!)),
    )
  )
    return false;
  return bets.reduce((sum, bet) => sum + bet.amount, amount) <= balance[asset];
}

export function returnMultiplier(bet: RouletteBet, asset: SplenderAsset) {
  return BigInt(1 + (asset === "wild" ? Math.floor(bet.multiplier / 2) : bet.multiplier));
}

export function evaluateBets(bets: readonly Bet[], pocket: number) {
  const asset = bets[0]?.asset;
  let amount = 0n;
  let payout = 0n;
  for (const bet of bets) {
    const definition = getBoardBet(bet.betId, "jewelry")!;
    amount += bet.amount;
    if (definition.numbers.includes(pocket))
      payout += bet.amount * returnMultiplier(definition, bet.asset);
  }
  const converted = asset === "coin" ? amount : amount * GEM_BET_VALUE;
  const priority = !asset ? 3 : payout > 0n ? (asset === "coin" ? 2 : 1) : asset === "coin" ? 4 : 5;
  return { asset, amount, payout, converted, priority };
}
