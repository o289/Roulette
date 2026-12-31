import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import { actionCost } from "../../../shared/games/splender-roulette/free-action.ts";
import {
  PURCHASE_COINS,
  RESERVE_COINS,
  SPLENDER_GEMS,
  type SplenderPublicPlayer,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type {
  CardFace,
  CardGemKind,
  CardLevel,
} from "../../../shared/games/splender-roulette/card-face.ts";

export type CardGemPayment = Partial<Record<CardGemKind, number>>;
type Buyer = Pick<SplenderPublicPlayer, "balance" | "owned" | "reserved" | "discountStage">;

const insufficientCoins = (shortfall: number) =>
  shortfall > 0 ? `コインが足りません ― あと ${shortfall.toLocaleString("ja-JP")} コイン` : null;

export function splenderCardPayment(
  card: CardFace,
  buyer: Buyer,
  payment: CardGemPayment = {},
  reserved = false,
  freeLimit = 0,
) {
  const rows = SPLENDER_GEMS.map((kind) => {
    const owned = buyer.owned.filter((item) => item.discount === kind).length;
    const base = card.gemCost[kind] ?? 0;
    const needed = Math.max(0, base - owned * (buyer.discountStage + 1));
    const available = buyer.balance[kind];
    const maximum = Math.min(needed, available);
    const paid = payment[kind] ?? maximum;
    return { kind, base, needed, available, maximum, paid, missing: needed - paid };
  });
  const invalid = rows.some(
    ({ paid, maximum }) => !Number.isSafeInteger(paid) || paid < 0 || paid > maximum,
  );
  const wild = rows.reduce((total, { missing }) => total + missing, 0);
  const shortage = wild - buyer.balance.wild;
  const cost = reserved ? 0 : actionCost(PURCHASE_COINS[card.level], freeLimit);
  const coins = purseTotal(buyer.balance.coin);
  const reason = invalid
    ? "支払う宝石は必要数と保有数の範囲で選んでください"
    : shortage > 0
      ? `宝石が足りません(万能宝石を使っても不足 ${shortage})`
      : insufficientCoins(cost - coins);
  return { rows, wild, cost, reason, coinsAfter: coins >= cost ? coins - cost : null };
}

export function splenderReservation(
  level: CardLevel,
  buyer: Pick<Buyer, "balance" | "reserved">,
  freeLimit = 0,
) {
  const cost = actionCost(RESERVE_COINS[level], freeLimit);
  const coins = purseTotal(buyer.balance.coin);
  const count = buyer.reserved.length;
  const reason = count >= 3 ? "予約は最大3枚です" : insufficientCoins(cost - coins);
  return { cost, count, reason, coinsAfter: coins >= cost ? coins - cost : null };
}
