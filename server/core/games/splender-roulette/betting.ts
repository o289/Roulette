import { canTargetBet, type BetBook } from "../../betting/bet-flow.ts";
import {
  addToPurse,
  purseFromTotal,
  purseFromValues,
  purseTotal,
  subtractFromPurse,
  type ChipPurse,
} from "../../../../shared/games/common/chip-purse.ts";
import {
  blocksOutsideBet,
  GEM_BET_VALUE,
  isOutsideBet,
  SPLENDER_ASSETS,
  SPLENDER_GEMS,
  type SplenderAsset,
  type SplenderBalance,
  type SplenderBetPayload,
  type SplenderGemAsset,
} from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import {
  splenderBoardBet,
  withSplenderMultiplier,
} from "../../../../shared/games/splender-roulette/payout.ts";
import {
  getBoardBet,
  type RouletteBet,
} from "../../../../shared/games/common/board/board-model.ts";
import {
  isChipAmount,
  isChipDenomination,
  type ChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";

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
export const outsideBet = isOutsideBet;
export const emptyBalance = (coins = 0): Balance => ({
  coin: purseFromTotal(coins),
  ruby: 0,
  sapphire: 0,
  emerald: 0,
  diamond: 0,
  onyx: 0,
  wild: 0,
});

/** 受け取ったBETの内容を検証して、共通の `BetStake` に直す。不正な形なら `null`。 */
export function stakeFromPayload(payload: unknown): SplenderBetPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const { asset } = payload as Partial<SplenderBetPayload>;
  if (asset === "coin") {
    const { values } = payload as { values?: unknown };
    if (!Array.isArray(values) || !values.length || !values.every(isChipDenomination)) return null;
    const amount = values.reduce((sum: number, value: ChipDenomination) => sum + value, 0);
    return isChipAmount(amount) ? { asset, values: [...values] } : null;
  }
  if (asset !== "wild" && !SPLENDER_GEMS.some((gem) => gem === asset)) return null;
  const { count } = payload as { count?: unknown };
  return typeof count === "number" && Number.isSafeInteger(count) && count > 0
    ? { asset: asset as SplenderGemAsset, count }
    : null;
}

const stakeAmount = (stake: SplenderBetPayload) =>
  stake.asset === "coin" ? stake.values.reduce((sum, value) => sum + value, 0) : stake.count;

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
  const { owner, betId } = candidate;
  return (
    canTargetBet(bets, owner, betId, "jewelry") &&
    !rejectsSplenderBet(bets, candidate) &&
    takeStake(balance, candidate) !== null
  );
}

/** SPLENDER 固有の規則(資産の固定、万能宝石の外側BET禁止、外側BETの排他)で、置けないとき `true`。 */
function rejectsSplenderBet(bets: readonly Bet[], candidate: Bet) {
  const { betId, amount, asset } = candidate;
  if (asset === "coin" ? !isChipAmount(amount) : !Number.isSafeInteger(amount)) return true;
  const definition = getBoardBet(betId, "jewelry");
  if (!definition || !SPLENDER_ASSETS.includes(asset) || amount <= 0) return true;
  const placed = bets.map((bet) => getBoardBet(bet.betId, "jewelry")!);
  return blocksOutsideBet(definition, asset, placed) || bets.some((bet) => bet.asset !== asset);
}

/** SPLENDER の台帳(`Player` の `bets` と `balance`)。共通のBETの流れ(`bet-flow.ts`)が扱う単位。 */
export type Wallet = { bets: Bet[]; balance: Balance };

/** SPLENDER の台帳を、共通のBETの流れに渡すアダプター。`nextId` は、新しいBETの識別子を作る。 */
export function splenderBook(nextId: () => string): BetBook<Wallet, SplenderGemAsset> {
  return {
    placed: (wallet) => wallet.bets,
    rejects: (wallet, owner, betId, stake) =>
      rejectsSplenderBet(wallet.bets, {
        id: "",
        owner,
        betId,
        asset: stake.asset,
        amount: stakeAmount(stake),
      }),
    place: (wallet, owner, betId, stake) => {
      const bet: Bet = {
        id: nextId(),
        owner,
        betId,
        asset: stake.asset,
        amount: stakeAmount(stake),
        ...(stake.asset === "coin" ? { values: stake.values } : {}),
      };
      const balance = takeStake(wallet.balance, bet);
      return balance ? { bets: [...wallet.bets, bet], balance } : null;
    },
    undo: (wallet) => {
      const bet = wallet.bets.at(-1);
      return bet
        ? { bets: wallet.bets.slice(0, -1), balance: returnStake(wallet.balance, bet) }
        : null;
    },
  };
}

export function returnMultiplier(bet: RouletteBet, asset: SplenderAsset) {
  const { multiplier } = withSplenderMultiplier(bet);
  return 1 + (asset === "wild" ? Math.floor(multiplier / 2) : multiplier);
}

export function evaluateBets(bets: readonly Bet[], pocket: number) {
  const asset = bets[0]?.asset;
  let amount = 0;
  let payout = 0;
  let coins: ChipPurse = purseFromValues([]);
  for (const bet of bets) {
    const definition = splenderBoardBet(bet.betId)!;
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
