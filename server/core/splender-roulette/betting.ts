import { canPlaceVariantBet } from "../../../shared/game-modes/roulette-rules.ts";
import {
  addToPurse,
  purseFromTotal,
  purseFromValues,
  purseTotal,
  subtractFromPurse,
  type ChipPurse,
} from "../../../shared/chip-purse.ts";
import {
  GEM_BET_VALUE,
  SPLENDER_ASSETS,
  SPLENDER_GEMS,
  type SplenderAsset,
  type SplenderBalance,
  type SplenderBetPayload,
} from "../../../shared/splender-roulette.ts";
import {
  getBoardBet,
  type BetKind,
  type RouletteBet,
} from "../../../src/game/board/board-model.ts";
import {
  isChipDenomination,
  type ChipDenomination,
  type ChipOwner,
} from "../../../src/game/state/chip-model.ts";

/** 保有。コインは額面別の枚数、宝石は個数。BETで置いた分は引かれている。 */
export type Balance = SplenderBalance;
export type Bet = {
  id: string;
  owner: ChipOwner;
  betId: string;
  asset: SplenderAsset;
  /** コインは合計額、宝石は個数。 */
  amount: number;
  /** コインのBETで置いた額面。 */
  values?: readonly ChipDenomination[];
};
const OUTSIDE: ReadonlySet<BetKind> = new Set(["outside", "column", "dozen"]);
export const outsideBet = (bet: RouletteBet) => OUTSIDE.has(bet.type);
export const emptyBalance = (coins = 0): Balance => ({
  coin: purseFromTotal(coins),
  ruby: 0,
  sapphire: 0,
  emerald: 0,
  diamond: 0,
  onyx: 0,
  wild: 0,
});

/** 受け取ったBETの内容を検証して、BETの金額と額面に直す。不正な形なら `null`。 */
export function stakeFromPayload(
  payload: unknown,
): Pick<Bet, "asset" | "amount" | "values"> | null {
  if (!payload || typeof payload !== "object") return null;
  const { asset } = payload as Partial<SplenderBetPayload>;
  if (asset === "coin") {
    const { values } = payload as { values?: unknown };
    if (!Array.isArray(values) || !values.length || !values.every(isChipDenomination)) return null;
    const amount = values.reduce((sum: number, value: ChipDenomination) => sum + value, 0);
    return Number.isSafeInteger(amount) ? { asset, amount, values } : null;
  }
  if (asset !== "wild" && !SPLENDER_GEMS.some((gem) => gem === asset)) return null;
  const { count } = payload as { count?: unknown };
  return typeof count === "number" && Number.isSafeInteger(count) && count > 0
    ? { asset: asset as SplenderAsset, amount: count }
    : null;
}

/** 資産ごとの保有量。コインは合計額、宝石は個数。 */
export function assetAmount(balance: Balance, asset: SplenderAsset): number {
  return asset === "coin" ? purseTotal(balance.coin) : balance[asset];
}
export const coinTotal = (balance: Balance) => purseTotal(balance.coin);

/** 置いたBETの分を、保有から引く。保有が足りなければ `null`。 */
export function takeStake(balance: Balance, bet: Bet): Balance | null {
  if (bet.asset === "coin") {
    const coin = subtractFromPurse(balance.coin, purseFromValues(bet.values ?? []));
    return coin ? { ...balance, coin } : null;
  }
  const held = balance[bet.asset];
  return held >= bet.amount ? { ...balance, [bet.asset]: held - bet.amount } : null;
}

/** 戻したBETの分を、保有へ返す。 */
export function returnStake(balance: Balance, bet: Bet): Balance {
  if (bet.asset === "coin")
    return { ...balance, coin: addToPurse(balance.coin, purseFromValues(bet.values ?? [])) };
  return { ...balance, [bet.asset]: balance[bet.asset] + bet.amount };
}

/**
 * BETを置けるか。`balance` は、すでに置いたBETの分が引かれた保有。
 * コインは置く額面の枚数、宝石は個数が、保有に足りている必要がある。
 */
export function canAddBet(bets: readonly Bet[], candidate: Bet, balance: Balance) {
  const { owner, betId, amount, asset } = candidate;
  if (!Number.isSafeInteger(amount)) return false;
  const definition = getBoardBet(betId, "jewelry");
  if (!definition || !SPLENDER_ASSETS.includes(asset) || amount <= 0) return false;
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
  return takeStake(balance, candidate) !== null;
}

export function returnMultiplier(bet: RouletteBet, asset: SplenderAsset) {
  return 1 + (asset === "wild" ? Math.floor(bet.multiplier / 2) : bet.multiplier);
}

export function evaluateBets(bets: readonly Bet[], pocket: number) {
  const asset = bets[0]?.asset;
  let amount = 0;
  let payout = 0;
  let coins: ChipPurse = purseFromValues([]);
  for (const bet of bets) {
    const definition = getBoardBet(bet.betId, "jewelry")!;
    amount += bet.amount;
    if (!definition.numbers.includes(pocket)) continue;
    const multiplier = returnMultiplier(definition, bet.asset);
    payout += bet.amount * multiplier;
    // コインは、賭けた額面をそのまま戻し、配当(賭け金を除く分)を大きい額面から順に分けて加える。
    if (bet.asset === "coin")
      coins = addToPurse(
        coins,
        addToPurse(
          purseFromValues(bet.values ?? []),
          purseFromTotal(bet.amount * (multiplier - 1)),
        ),
      );
  }
  const converted = asset === "coin" ? amount : amount * GEM_BET_VALUE;
  const priority = !asset ? 3 : payout > 0 ? (asset === "coin" ? 2 : 1) : asset === "coin" ? 4 : 5;
  return { asset, amount, payout, converted, priority, coins };
}
