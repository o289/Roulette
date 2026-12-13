import { JEWEL_POCKETS, type RouletteVariant } from '../roulette.ts';

export const ALL_JEWELS_BET_ID = 'all-jewels';

/** Shared mode-level policy for the jewelry variant. All enabled modes reuse this rule set. */
export const JEWELRY_VARIANT_RULES = Object.freeze({
  straightMultiplier: 53,
  allJewelsProfitMultiplier: 20,
  mutuallyExclusiveBetCategories: true,
});

export type JewelryBetCategory = 'regular' | 'all-jewels' | `single-jewel:${number}`;
export const JEWELRY_BET_CATEGORIES: readonly JewelryBetCategory[] = Object.freeze([
  'regular', ...JEWEL_POCKETS.map(({ id }) => `single-jewel:${id}` as const), 'all-jewels',
]);

export function jewelryBetCategory(betId: string): JewelryBetCategory {
  if (betId === ALL_JEWELS_BET_ID) return 'all-jewels';
  const jewel = JEWEL_POCKETS.find(({ id }) => betId === `straight:${id}`);
  return jewel ? `single-jewel:${jewel.id}` : 'regular';
}

export function isJewelryBetId(betId: string) {
  return jewelryBetCategory(betId) !== 'regular';
}

export function canPlaceVariantBet<T extends { owner: string; betId: string }>(
  bets: readonly T[], owner: string, betId: string, variant: RouletteVariant,
) {
  if (variant !== 'jewelry') return true;
  const candidate = jewelryBetCategory(betId);
  return !bets.some((bet) => bet.owner === owner && jewelryBetCategory(bet.betId) !== candidate);
}

export function blockedJewelryBetCategories(ownerBets: readonly { betId: string }[]): readonly JewelryBetCategory[] {
  if (!ownerBets.length) return [];
  const active = new Set(ownerBets.map(({ betId }) => jewelryBetCategory(betId)));
  if (active.size !== 1) return JEWELRY_BET_CATEGORIES;
  return JEWELRY_BET_CATEGORIES.filter((category) => !active.has(category));
}

export function compatibleAutoBetTargets<T extends { id: string }>(
  targets: readonly T[], ownerBets: readonly { betId: string }[], variant: RouletteVariant,
) {
  if (variant !== 'jewelry' || !ownerBets.length) return targets;
  const categories = new Set(ownerBets.map(({ betId }) => jewelryBetCategory(betId)));
  if (categories.size !== 1) return [];
  const [category] = categories;
  return targets.filter((target) => jewelryBetCategory(target.id) === category);
}
