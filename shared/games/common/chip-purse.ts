import {
  CHIP_AMOUNT_UNIT,
  CHIP_DENOMINATIONS,
  isChipAmount,
  type ChipDenomination,
} from "./state/chip-model.ts";
import { makeDenominations } from "./state/roulette-settlement.ts";

/** 額面別のコインの枚数。ROULETTE の保有(`ChipCounts`)と同じ形。 */
export type ChipPurse = Readonly<Record<ChipDenomination, number>>;

const HIGH_FIRST = [...CHIP_DENOMINATIONS].reverse();
const LARGEST = HIGH_FIRST[0]!;
/** 支払う組み合わせを総当たりで探す額の幅。これより大きい分は、大きい額面で先に払う。 */
const SEARCH_RANGE = 3 * LARGEST;

const eachValue = (count: (value: ChipDenomination) => number): Record<ChipDenomination, number> =>
  Object.fromEntries(CHIP_DENOMINATIONS.map((value) => [value, count(value)])) as Record<
    ChipDenomination,
    number
  >;
export const EMPTY_PURSE: ChipPurse = eachValue(() => 0);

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
  return eachValue((value) => purse[value] + added[value]);
}

export function subtractFromPurse(purse: ChipPurse, removed: ChipPurse): ChipPurse | null {
  const result = eachValue((value) => purse[value] - removed[value]);
  return CHIP_DENOMINATIONS.every((value) => result[value] >= 0) ? result : null;
}

/**
 * `price` 以上で超過が最小になるコインを選ぶ。同じ合計なら枚数が少ない方、
 * それも同じなら大きい額面を多く使う方。手持ちの合計は `price` 以上であること。
 */
function pickCoins(purse: ChipPurse, price: number): ChipPurse {
  const picked = { ...EMPTY_PURSE } as Record<ChipDenomination, number>;
  let rest = price;
  for (const value of HIGH_FIRST) {
    const count = Math.max(0, Math.min(purse[value], Math.floor((rest - SEARCH_RANGE) / value)));
    picked[value] = count;
    rest -= count * value;
    // この額面が残る間は、小さい額面を先に使わない。
    if (count < purse[value]) break;
  }
  const left = subtractFromPurse(purse, picked)!;
  // 超過は、使う中で最も大きいコインより小さい。
  const limit = Math.min(purseTotal(left), rest + LARGEST) / CHIP_AMOUNT_UNIT;
  let coins = Array.from({ length: limit + 1 }, (_, sum) => (sum ? Infinity : 0));
  const used = CHIP_DENOMINATIONS.map((value) => {
    const unit = value / CHIP_AMOUNT_UNIT;
    const taken = Array.from({ length: limit + 1 }, () => 0);
    coins = coins.map((without, sum) => {
      let best = without;
      for (let count = 1; count <= left[value] && count * unit <= sum; count++) {
        const total = coins[sum - count * unit]! + count;
        if (total <= best && total < Infinity) {
          best = total;
          taken[sum] = count;
        }
      }
      return best;
    });
    return taken;
  });
  let sum = rest / CHIP_AMOUNT_UNIT;
  while (coins[sum] === Infinity) sum++;
  for (let index = CHIP_DENOMINATIONS.length - 1; index >= 0; index--) {
    const value = CHIP_DENOMINATIONS[index]!;
    const count = used[index]![sum]!;
    picked[value] += count;
    sum -= (count * value) / CHIP_AMOUNT_UNIT;
  }
  return picked;
}

/**
 * 価格を、額面の枚数から払う。
 * ちょうど払えるならそのまま払い、払えなければ、価格以上で超過が最小になる合計を払って、
 * 差額を大きい額面から順におつりとして返す(おつりの元手は無制限)。
 * 同じ合計なら、枚数が最も少ない組み合わせを選ぶ。
 * 手持ちの合計が価格に足りなければ `null`。
 */
export function payFromPurse(
  purse: ChipPurse,
  price: number,
): { paid: ChipPurse; change: ChipPurse; purse: ChipPurse } | null {
  if (!isChipAmount(price) || purseTotal(purse) < price) return null;
  const paid = pickCoins(purse, price);
  const change = purseFromTotal(purseTotal(paid) - price);
  return { paid, change, purse: addToPurse(subtractFromPurse(purse, paid)!, change) };
}
