import { actionCost } from "../../../../shared/games/splender-roulette/free-action.ts";
import {
  GEM_TAKE_COUNTS,
  RESERVE_COINS,
  SPLENDER_GEMS,
  TAKE_GEMS_COINS,
  UPGRADE_COINS,
  type ReservedCard,
  type SplenderAction,
} from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import type {
  CardFace,
  CardGemKind,
} from "../../../../shared/games/splender-roulette/card-face.ts";
import type { NobleFace } from "../../../../shared/games/splender-roulette/noble-face.ts";
import { payFromPurse } from "../../../../shared/games/common/chip-purse.ts";
import { coinTotal, type Balance } from "./betting.ts";

export type Account = {
  balance: Balance;
  owned: CardFace[];
  reserved: ReservedCard[];
  discountStage: number;
};
type GemCost = Record<CardGemKind, number>;
type AvailableCard = { card: CardFace; row: number; slot: number; reserved: boolean };

export function countCards(owned: readonly CardFace[]) {
  return Object.fromEntries(
    SPLENDER_GEMS.map((kind) => [kind, owned.filter((card) => card.discount === kind).length]),
  ) as GemCost;
}

export function discountedCost(account: Account, card: CardFace): GemCost {
  const owned = countCards(account.owned);
  return Object.fromEntries(
    SPLENDER_GEMS.map((color) => [
      color,
      Math.max(0, (card.gemCost[color] ?? 0) - owned[color] * (1 + account.discountStage)),
    ]),
  ) as GemCost;
}

function payment(account: Account, card: CardFace, chosen?: Partial<GemCost>) {
  const cost = discountedCost(account, card);
  let wild = 0;
  const regular: Partial<Record<CardGemKind, number>> = {};
  for (const color of SPLENDER_GEMS) {
    const available = account.balance[color];
    const needed = cost[color];
    const quantity = chosen?.[color];
    if (
      quantity !== undefined &&
      (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > cost[color])
    )
      return null;
    const paid = quantity === undefined ? Math.min(available, needed) : quantity;
    if (paid > available) return null;
    regular[color] = paid;
    wild += needed - paid;
  }
  return wild <= account.balance.wild ? { regular, wild } : null;
}

/** コインの支払い。額面の枚数から払い、ちょうど払えなければ超過分をおつりで返す。 */
function spendCoins(account: Account, price: number) {
  if (price === 0) return true;
  const result = payFromPurse(account.balance.coin, price);
  if (!result) return false;
  account.balance.coin = result.purse;
  return true;
}

function purchasable(account: Account, match: AvailableCard) {
  return (
    (match.reserved || coinTotal(account.balance) >= match.card.coinCost) &&
    payment(account, match.card) !== null
  );
}

function cardsInMarket(market: readonly (readonly CardFace[])[]): AvailableCard[] {
  return market.flatMap((deck, row) =>
    deck.map((card, slot) => ({ card, row, slot, reserved: false })),
  );
}

export function availableActions(
  account: Account,
  market: readonly (readonly CardFace[])[],
): SplenderAction[] {
  const open = cardsInMarket(market);
  const reserved = account.reserved.map(({ card }, slot) => ({
    card,
    slot,
    reserved: true,
    row: -1,
  }));
  const actions: SplenderAction[] = [...open, ...reserved]
    .filter((entry) => purchasable(account, entry))
    .map(({ card }) => ({ type: "buying", cardId: card.id }));
  if (coinTotal(account.balance) >= TAKE_GEMS_COINS) {
    for (const color of SPLENDER_GEMS) actions.push({ type: "takingGems", colors: [color] });
    for (let a = 0; a < SPLENDER_GEMS.length; a++) {
      for (let b = a + 1; b < SPLENDER_GEMS.length; b++) {
        for (let c = b + 1; c < SPLENDER_GEMS.length; c++) {
          actions.push({
            type: "takingGems",
            colors: [SPLENDER_GEMS[a], SPLENDER_GEMS[b], SPLENDER_GEMS[c]],
          });
        }
      }
    }
  }
  if (account.reserved.length < 3) {
    for (const level of [1, 2, 3] as const) {
      if (coinTotal(account.balance) < RESERVE_COINS[level]) continue;
      actions.push({ type: "reserving", deck: level });
      for (const card of market[level - 1]) actions.push({ type: "reserving", cardId: card.id });
    }
  }
  const upgrade = UPGRADE_COINS[account.discountStage];
  if (upgrade !== undefined && coinTotal(account.balance) >= upgrade)
    actions.push({ type: "upgrading" });
  return actions;
}

export function eligibleNobles(account: Account, nobles: readonly (NobleFace | null)[]) {
  const owned = countCards(account.owned);
  return nobles.filter(
    (tile): tile is NobleFace =>
      tile !== null && tile.requirements.every(({ kind, cards }) => owned[kind] >= cards),
  );
}

export function applyAction(
  account: Account,
  market: CardFace[][],
  action: SplenderAction,
  draw: (level: CardFace["level"]) => CardFace,
  /** この金額以下の行動代は払わない(コインの当たり)。 */
  freeLimit = 0,
) {
  const costOf = (price: number) => actionCost(price, freeLimit);
  if (action.type === "takingGems") {
    const colors = action.colors;
    if (
      !Array.isArray(colors) ||
      (colors.length !== 1 && colors.length !== 3) ||
      new Set(colors).size !== colors.length ||
      !colors.every((color) => SPLENDER_GEMS.includes(color)) ||
      coinTotal(account.balance) < costOf(TAKE_GEMS_COINS)
    )
      return null;
    spendCoins(account, costOf(TAKE_GEMS_COINS));
    for (const color of colors) account.balance[color] += GEM_TAKE_COUNTS[colors.length];
    return { points: 0 };
  }

  if (action.type === "upgrading") {
    const price = UPGRADE_COINS[account.discountStage];
    if (price === undefined || coinTotal(account.balance) < costOf(price)) return null;
    spendCoins(account, costOf(price));
    account.discountStage++;
    return { points: 0 };
  }

  const open = cardsInMarket(market);
  if (action.type === "reserving") {
    if (account.reserved.length >= 3) return null;
    const entry =
      "cardId" in action ? open.find(({ card }) => card.id === action.cardId) : undefined;
    const level = "deck" in action ? action.deck : entry?.card.level;
    if (
      (level !== 1 && level !== 2 && level !== 3) ||
      coinTotal(account.balance) < costOf(RESERVE_COINS[level])
    )
      return null;
    const card = entry ? entry.card : draw(level);
    if (entry) market[entry.row][entry.slot] = draw(level);
    spendCoins(account, costOf(RESERVE_COINS[level]));
    account.balance.wild += level;
    account.reserved.push({ card, hidden: !entry });
    return { points: 0 };
  }

  if (action.type !== "buying") return null;
  const ownedReservation = account.reserved.findIndex(({ card }) => card.id === action.cardId);
  const item =
    ownedReservation >= 0
      ? {
          card: account.reserved[ownedReservation].card,
          slot: ownedReservation,
          row: -1,
          reserved: true,
        }
      : open.find(({ card }) => card.id === action.cardId);
  if (!item || (!item.reserved && coinTotal(account.balance) < costOf(item.card.coinCost)))
    return null;
  const cost = payment(account, item.card, action.regularGems);
  if (!cost) return null;
  if (item.reserved) account.reserved.splice(item.slot, 1);
  else {
    market[item.row][item.slot] = draw(item.card.level);
    spendCoins(account, costOf(item.card.coinCost));
  }
  for (const color of SPLENDER_GEMS) account.balance[color] -= cost.regular[color] ?? 0;
  account.balance.wild -= cost.wild;
  account.owned.push(item.card);
  return { points: item.card.points };
}
