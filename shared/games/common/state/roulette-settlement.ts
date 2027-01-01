import { DEFAULT_ROULETTE_VARIANT, pocketOrder, type RouletteVariant } from "../roulette.ts";
import { getBoardBet, type RouletteBet } from "../board/board-model.ts";
import type { PlacedBetChip } from "./board-bets.ts";
import { chipsByPlayer } from "../board/board-chip-layout.ts";
import {
  CHIP_DENOMINATIONS,
  CHIP_OWNERS,
  isChipAmount,
  isChipDenomination,
  type ChipDenomination,
  type ChipOwner,
} from "./chip-model.ts";

const HIGH_FIRST = [...CHIP_DENOMINATIONS].reverse();
export const DEALER_STOCK_LIMITS = {
  initial: 6,
  visibleMax: 12,
  refillBelow: 3,
  refillTo: 6,
} as const;
export const DEALER_OWNERS = Object.keys(CHIP_OWNERS) as ChipOwner[];
export const DEALER_VALUES: readonly ChipDenomination[] = HIGH_FIRST;
/**
 * SPLENDER の宝石のチップ1枚の単位。額面ではないので、ROULETTE のBETでは受け付けない。
 * 精算の台帳は、コインと同じ形で扱う。
 */
export const GEM_CHIP_AMOUNT = 1;
export type SettlementCoin = PlacedBetChip & {
  amount: ChipDenomination | typeof GEM_CHIP_AMOUNT;
};
export type PayoutPlayer = {
  owner: ChipOwner;
  stake: readonly SettlementCoin[];
  payout: readonly SettlementCoin[];
  amount: number;
};
export type WinningBet = {
  bet: RouletteBet;
  players: readonly PayoutPlayer[];
  total: number;
};
export type LosingBet = { bet: RouletteBet; coins: readonly SettlementCoin[] };

export function makeDenominations(amount: number): ChipDenomination[] {
  if (!isChipAmount(amount))
    throw new RangeError("A payout must be a nonnegative multiple of the chip unit");
  const coins: ChipDenomination[] = [];
  for (const value of HIGH_FIRST) {
    const count = Math.floor(amount / value);
    for (let i = 0; i < count; i++) coins.push(value);
    amount -= count * value;
  }
  return coins;
}

export type DirectPayout = {
  owner: ChipOwner;
  amount: number;
  values: readonly ChipDenomination[];
};
export type SettlementPlan = {
  losing: readonly LosingBet[];
  winning: readonly WinningBet[];
  directPayouts?: readonly DirectPayout[];
  /** プレイヤーの手持ちから、ディーラーが受け取る分。 */
  directCharges?: readonly DirectPayout[];
};

export function planSettlement(
  items: readonly PlacedBetChip[],
  number: number,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
  /** 配当の倍率が盤と違うゲームは、自分の賭け先を返す。 */
  betOf: (betId: string) => RouletteBet | null = (betId) => getBoardBet(betId, variant),
): SettlementPlan {
  if (!pocketOrder(variant).includes(number)) throw new RangeError("Invalid winning pocket");
  const stakes = new Map<string, SettlementCoin[]>();
  const ids = new Set(items.map((item) => item.id));
  for (const item of items) {
    if (!isChipDenomination(item.amount) && item.amount !== GEM_CHIP_AMOUNT)
      throw new RangeError("Invalid denomination in the round ledger");
    const entry: SettlementCoin = { ...item, amount: item.amount };
    const group = stakes.get(item.betId);
    if (group) group.push(entry);
    else stakes.set(item.betId, [entry]);
  }
  const losing: LosingBet[] = [],
    winning: WinningBet[] = [];
  let nextId = 0;
  for (const [id, stake] of stakes) {
    const bet = betOf(id);
    if (!bet) throw new RangeError("Invalid BET in the round ledger");
    if (!bet.numbers.includes(number)) {
      losing.push({ bet, coins: stake });
      continue;
    }
    const players = chipsByPlayer(stake).map(([owner, group]) => {
      const amount = group.reduce((sum, coin) => sum + coin.amount, 0) * bet.multiplier;
      // 宝石は額面に分けず、1単位ずつ配る。
      const values: SettlementCoin["amount"][] = group.every(
        (coin) => coin.amount === GEM_CHIP_AMOUNT,
      )
        ? Array.from({ length: amount }, () => GEM_CHIP_AMOUNT)
        : makeDenominations(amount);
      const payout = values.map((value): SettlementCoin => {
        let coinId: string;
        do {
          coinId = `payout:${nextId++}`;
        } while (ids.has(coinId));
        return {
          id: coinId,
          batchId: "round-payout",
          owner,
          betId: bet.id,
          amount: value,
        };
      });
      return { owner, stake: group, payout, amount };
    });
    winning.push({
      bet,
      players,
      total: players.reduce((sum, player) => sum + player.amount, 0),
    });
  }
  winning.sort((a, b) => a.total - b.total || a.bet.id.localeCompare(b.bet.id));
  return { losing, winning };
}

export class DealerStock {
  private readonly counts = new Map<string, number>();
  constructor() {
    for (const owner of DEALER_OWNERS) {
      for (const amount of DEALER_VALUES) this.write(owner, amount, DEALER_STOCK_LIMITS.initial);
    }
  }

  count(owner: ChipOwner, amount: ChipDenomination) {
    return this.counts.get(`${owner}:${amount}`) ?? 0;
  }

  visibleCount(owner: ChipOwner, amount: ChipDenomination) {
    return Math.min(DEALER_STOCK_LIMITS.visibleMax, this.count(owner, amount));
  }

  add(owner: ChipOwner, amount: ChipDenomination, count: number) {
    this.write(owner, amount, this.count(owner, amount) + count);
  }

  take(owner: ChipOwner, amount: ChipDenomination, count: number) {
    const current = this.count(owner, amount);
    const refill = current < count ? DEALER_STOCK_LIMITS.refillTo : 0;
    this.write(owner, amount, Math.max(current, count) + refill - count);
  }

  tidy() {
    for (const owner of DEALER_OWNERS)
      for (const amount of DEALER_VALUES) {
        const count = this.count(owner, amount);
        if (count < DEALER_STOCK_LIMITS.refillBelow || count > DEALER_STOCK_LIMITS.visibleMax) {
          this.write(owner, amount, DEALER_STOCK_LIMITS.refillTo);
        }
      }
  }

  copy() {
    const next = new DealerStock();
    for (const [key, count] of this.counts) next.counts.set(key, count);
    return next;
  }

  private write(owner: ChipOwner, amount: ChipDenomination, count: number) {
    this.counts.set(`${owner}:${amount}`, count);
  }
}
