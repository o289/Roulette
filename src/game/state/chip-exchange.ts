import { CHIP_DENOMINATIONS, type ChipDenomination } from "./chip-model.ts";
import type { ChipCounts } from "./player-chip-wallet.ts";

export function chipValue(held: ChipCounts): number {
  return CHIP_DENOMINATIONS.reduce((total, value) => total + held[value] * value, 0);
}

export function exchangeStep(from: ChipDenomination, to: ChipDenomination) {
  return Math.max(1, to / from);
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
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Number.isSafeInteger(amount) ||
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
