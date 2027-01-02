import {
  CHIP_AMOUNT_UNIT,
  CHIP_DENOMINATIONS,
  isChipAmount,
  type ChipDenomination,
} from "./chip-model.ts";
import type { ChipCounts } from "./player-chip-wallet.ts";

export function chipValue(held: ChipCounts): number {
  return CHIP_DENOMINATIONS.reduce((total, value) => total + held[value] * value, 0);
}

const greatestDivisor = (a: number, b: number): number => (b ? greatestDivisor(b, a % b) : a);

/** 合計金額が変わらない、`from` の最小の枚数。 */
export function exchangeStep(from: ChipDenomination, to: ChipDenomination) {
  const source = from / CHIP_AMOUNT_UNIT;
  const target = to / CHIP_AMOUNT_UNIT;
  return target / greatestDivisor(source, target);
}

export function quoteExchange(
  held: ChipCounts,
  from: ChipDenomination,
  to: ChipDenomination,
  count: number,
  reserved = 0,
) {
  const amount = from * count;
  if (
    from === to ||
    // 2.5は端数やあまりで生まれるだけで、両替では受け取れない。
    to === CHIP_AMOUNT_UNIT ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !isChipAmount(amount) ||
    count > held[from] - reserved ||
    amount % to !== 0 ||
    !Number.isSafeInteger(held[to] + amount / to)
  )
    return null;
  const received = amount / to;
  return {
    amount,
    received,
    held: { ...held, [from]: held[from] - count, [to]: held[to] + received },
  };
}
