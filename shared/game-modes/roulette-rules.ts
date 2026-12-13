import { JEWEL_POCKETS, type RouletteVariant } from '../roulette.ts';

/** Shared mode-level policy for the jewelry variant. All enabled modes reuse this rule set. */
export const JEWELRY_VARIANT_RULES = Object.freeze({
  straightMultiplier: 53,
  mutuallyExclusiveBetCategories: true,
});

export function isJewelryBetId(betId: string) {
  return JEWEL_POCKETS.some(({ id }) => betId === `straight:${id}`);
}

export function canPlaceVariantBet<T extends { owner: string; betId: string }>(
  bets: readonly T[], owner: string, betId: string, variant: RouletteVariant,
) {
  if (variant !== 'jewelry') return true;
  const candidateIsJewelry = isJewelryBetId(betId);
  return !bets.some((bet) => bet.owner === owner && isJewelryBetId(bet.betId) !== candidateIsJewelry);
}

export function compatibleAutoBetTargets<T extends { id: string }>(
  targets: readonly T[], ownerBets: readonly { betId: string }[], variant: RouletteVariant,
) {
  if (variant !== 'jewelry' || !ownerBets.length) return targets;
  const jewelryOnly = ownerBets.some(({ betId }) => isJewelryBetId(betId));
  return targets.filter((target) => isJewelryBetId(target.id) === jewelryOnly);
}
