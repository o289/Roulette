import { CHIP_DENOMINATIONS, type ChipDenomination } from "./games/common/state/chip-model.ts";
import { makeDenominations } from "./games/common/state/roulette-settlement.ts";

/** 額面別のコインの枚数。ROULETTE の保有(`ChipCounts`)と同じ形。 */
export type ChipPurse = Readonly<Record<ChipDenomination, number>>;

const HIGH_FIRST = [...CHIP_DENOMINATIONS].reverse();
export const EMPTY_PURSE: ChipPurse = { 1: 0, 10: 0, 100: 0, 1000: 0 };

export function purseTotal(purse: ChipPurse): number {
  return HIGH_FIRST.reduce((sum, value) => sum + value * purse[value], 0);
}

/** 額面の列を、額面別の枚数にまとめる。 */
export function purseFromValues(values: readonly ChipDenomination[]): ChipPurse {
  const purse = { ...EMPTY_PURSE };
  for (const value of values) purse[value]++;
  return purse;
}

/** 合計金額を、大きい額面から順に割り振った枚数にする(ROULETTE の配当と同じ割り振り)。 */
export function purseFromTotal(total: number): ChipPurse {
  return purseFromValues(makeDenominations(total));
}

export function addToPurse(purse: ChipPurse, added: ChipPurse): ChipPurse {
  return {
    1: purse[1] + added[1],
    10: purse[10] + added[10],
    100: purse[100] + added[100],
    1000: purse[1000] + added[1000],
  };
}

export function subtractFromPurse(purse: ChipPurse, removed: ChipPurse): ChipPurse | null {
  const result = {
    1: purse[1] - removed[1],
    10: purse[10] - removed[10],
    100: purse[100] - removed[100],
    1000: purse[1000] - removed[1000],
  };
  return CHIP_DENOMINATIONS.every((value) => result[value] >= 0) ? result : null;
}

/** 手持ちから、大きい額面を先に使って、ちょうど `amount` を作る。作れなければ `null`。 */
function pickExact(purse: ChipPurse, amount: number): ChipPurse | null {
  const picked = { ...EMPTY_PURSE } as Record<ChipDenomination, number>;
  for (const value of HIGH_FIRST) {
    const count = Math.min(purse[value], Math.floor(amount / value));
    picked[value] = count;
    amount -= count * value;
  }
  return amount === 0 ? picked : null;
}

/**
 * 価格を、額面の枚数から払う。
 * ちょうど払えるならそのまま払い、払えなければ、価格以上で超過が最小になる合計を払って、
 * 差額を大きい額面から順におつりとして返す(おつりの元手は無制限)。
 * 同じ合計なら、大きい額面から順に使う(枚数が最も少ない組み合わせになる)。
 * 手持ちの合計が価格に足りなければ `null`。
 */
export function payFromPurse(
  purse: ChipPurse,
  price: number,
): { paid: ChipPurse; change: ChipPurse; purse: ChipPurse } | null {
  if (!Number.isSafeInteger(price) || price < 0) return null;
  const held = purseTotal(purse);
  if (held < price) return null;
  for (let total = price; total <= held; total++) {
    const paid = pickExact(purse, total);
    if (!paid) continue;
    const change = purseFromTotal(total - price);
    return { paid, change, purse: addToPurse(subtractFromPurse(purse, paid)!, change) };
  }
  return null;
}
