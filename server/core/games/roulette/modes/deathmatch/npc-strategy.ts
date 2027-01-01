import type { NpcPersonality } from "../../../../../../shared/games/common/npc.ts";
import {
  compatibleAutoBetTargets,
  isJewelryBetId,
} from "../../../../../../shared/games/common/roulette-rules.ts";
import type { DeathmatchState } from "../../../../../../shared/games/roulette/public-room-state.ts";
import {
  pocketOrder,
  type RouletteVariant,
} from "../../../../../../shared/games/common/roulette.ts";
import {
  boardBets,
  getBoardBet,
  type RouletteBet,
} from "../../../../../../shared/games/common/board/board-model.ts";
import type { PlacedBetChip } from "../../../../../../shared/games/common/state/board-bets.ts";
import {
  AUTO_AMOUNT_UNIT,
  ceilToUnit,
  floorToUnit,
  type ChipOwner,
} from "../../../../../../shared/games/common/state/chip-model.ts";

export type NpcWager = { betId: string; amount: number };
type Plan = { wagers: readonly NpcWager[]; score: number };
export type NpcDecision = {
  match: DeathmatchState;
  bets: readonly PlacedBetChip[];
  owner: ChipOwner;
  personality: NpcPersonality;
  variant: RouletteVariant;
  now: number;
};
export const traits = {
  cautious: { share: 0.12, inside: 0.13, spread: 2, survival: 3.6, gain: 0.7, rivals: 1.1 },
  balanced: { share: 0.25, inside: 0.5, spread: 3, survival: 2.4, gain: 1.3, rivals: 1.6 },
  aggressive: { share: 0.47, inside: 0.85, spread: 2, survival: 1.7, gain: 2.3, rivals: 1.6 },
  gambler: { share: 0.72, inside: 0.94, spread: 1, survival: 1.0, gain: 2.8, rivals: 1.5 },
  strategic: { share: 0.31, inside: 0.55, spread: 2, survival: 2.5, gain: 1.1, rivals: 3.0 },
};
const isOutside = (bet: RouletteBet) =>
  bet.type === "outside" || bet.type === "column" || bet.type === "dozen";

export function aggregateNpcBets(bets: readonly PlacedBetChip[]) {
  const perOwner = new Map<ChipOwner, Map<string, number>>();
  for (const chip of bets) {
    let positions = perOwner.get(chip.owner);
    if (!positions) {
      positions = new Map();
      perOwner.set(chip.owner, positions);
    }
    positions.set(chip.betId, (positions.get(chip.betId) ?? 0) + chip.amount);
  }
  return new Map(
    [...perOwner].map(([owner, positions]) => [
      owner,
      [...positions].map(([betId, amount]) => ({ betId, amount })),
    ]),
  );
}

export function projectedAssets(
  assets: number,
  wagers: readonly NpcWager[],
  variant: RouletteVariant,
) {
  const bets = wagers.map(({ betId, amount }) => ({ bet: getBoardBet(betId, variant), amount }));
  const held = assets - wagers.reduce((total, wager) => total + wager.amount, 0);
  return pocketOrder(variant).map(
    (pocket) =>
      held +
      bets.reduce(
        (total, { bet, amount }) =>
          total + (bet?.numbers.includes(pocket) ? amount * (bet.multiplier + 1) : 0),
        0,
      ),
  );
}

type RankingPolicy = {
  minimum: number;
  survivalThreshold: number;
  shareAdjustment: number;
  rankWeight: number;
  jewelPreference?: number;
  growthWeight?: number;
  target?: { assets: number; weight: number };
};

export function chooseNpcPlan(
  input: NpcDecision,
  random: () => number,
  limit = 42,
  hasTime = () => true,
  ranking?: RankingPolicy,
): { best: Plan; current?: Plan } | undefined {
  const { match, bets, owner, personality, variant, now } = input;
  const self = match.players[owner];
  const minimum = ranking?.minimum ?? match.minimumBet;
  if (!self || self.eliminated || self.confirmed || !minimum || self.assets < minimum) return;
  const { assets } = self;
  const threshold = ranking?.survivalThreshold ?? match.nextMinimumBet;
  const risk = Math.min(1, threshold / assets);
  const trait = traits[personality];
  const positions = aggregateNpcBets(bets);
  const rivals = (Object.entries(match.players) as [ChipOwner, typeof self][]).filter(
    ([seat, player]) => seat !== owner && !player.eliminated,
  );
  const opposition = rivals.map(([seat, player]) => ({
    player,
    forecast: projectedAssets(player.assets, positions.get(seat) ?? [], variant),
  }));
  const lead = opposition.length
    ? Math.max(...opposition.map(({ player }) => player.assets))
    : assets;
  const behind = Math.max(0, Math.min(1, (lead - assets) / Math.max(1, lead)));
  const opponentRisk = opposition.length
    ? opposition.reduce(
        (sum, { forecast }) =>
          sum + forecast.filter((value) => value < threshold).length / forecast.length,
        0,
      ) / opposition.length
    : 0;
  const urgency = Math.max(0, 1 - ((match.endsAt ?? now) - now) / 9000);
  const preferredShare = Math.max(
    minimum / assets,
    Math.min(
      1,
      trait.share +
        behind * 0.2 +
        risk * 0.17 -
        opponentRisk * 0.19 +
        (ranking?.shareAdjustment ?? 0),
    ),
  );
  const grade = (wagers: readonly NpcWager[]) => {
    const stake = wagers.reduce((sum, wager) => sum + wager.amount, 0);
    const inside = wagers.reduce(
      (sum, wager) => sum + (isOutside(getBoardBet(wager.betId, variant)!) ? 0 : wager.amount),
      0,
    );
    const personalityFit =
      1 -
      Math.abs(stake / assets - preferredShare) -
      Math.abs(inside / stake - trait.inside) * 0.65 -
      Math.abs(wagers.length - trait.spread) * 0.12;
    const outcome = projectedAssets(assets, wagers, variant);
    let survival = 0,
      growth = 0,
      competitive = 0,
      wins = 0,
      reachesTarget = 0,
      losesRace = 0;
    for (const [index, future] of outcome.entries()) {
      const gain = (future - assets) / assets;
      growth += gain > 0 ? Math.min(3, Math.sqrt(gain)) + (gain >= 0.75 ? 0.75 : 0) : gain * 1.2;
      const stillIn = future > 0 && future >= threshold;
      const outlasts = opposition.every(({ player, forecast }) => {
        const other = forecast[index];
        return (
          player.confirmed &&
          other < threshold &&
          (future > other ||
            (future === other && self.totalBet + stake >= player.totalBet + player.stake))
        );
      });
      if (stillIn || outlasts) survival++;
      if (
        ranking &&
        opposition.every(({ player, forecast }) => {
          const other = player.confirmed ? forecast[index] : (forecast[index] + player.assets) / 2;
          return (
            future > other ||
            (future === other && self.totalBet + stake >= player.totalBet + player.stake)
          );
        })
      )
        wins++;
      if (ranking?.target) {
        const goal = ranking.target.assets;
        const ahead = opposition.every(
          ({ player, forecast }) =>
            future > forecast[index] ||
            (future === forecast[index] && self.totalBet + stake >= player.totalBet + player.stake),
        );
        if (future >= goal && ahead) reachesTarget++;
        else if (opposition.some(({ forecast }) => forecast[index] >= goal)) losesRace++;
      }
      for (const { player, forecast } of opposition) {
        const confidence = player.confirmed ? 1 : 0.48;
        const other = confidence * forecast[index] + (1 - confidence) * player.assets;
        competitive +=
          (future >= other ? 1 : 0) * (0.5 + behind / 2) + (stillIn && other < threshold ? 0.5 : 0);
      }
    }
    return (
      personalityFit * 2.2 +
      (survival / outcome.length) * (trait.survival + risk * 2 + urgency * 0.4) +
      (growth / outcome.length) * (trait.gain + behind) * (ranking?.growthWeight ?? 1) +
      (competitive / (outcome.length * Math.max(1, opposition.length))) * (trait.rivals + behind) +
      (wins / outcome.length) * (ranking?.rankWeight ?? 0) +
      ((reachesTarget - losesRace * 0.45) / outcome.length) * (ranking?.target?.weight ?? 0)
    );
  };
  const valid = boardBets(variant);
  const targetWagers = ranking?.target
    ? valid.flatMap((bet) => {
        const needed = Math.max(
          minimum,
          ceilToUnit((ranking.target!.assets - assets) / bet.multiplier, AUTO_AMOUNT_UNIT),
        );
        return needed <= assets ? [{ betId: bet.id, amount: needed }] : [];
      })
    : [];
  const outside = valid.filter(isOutside);
  const inside = valid.filter((bet) => !isOutside(bet));
  const jewels = ranking?.jewelPreference ? valid.filter((bet) => isJewelryBetId(bet.id)) : [];
  const observed = [...positions]
    .filter(([seat]) => seat !== owner)
    .flatMap(([, wagers]) => wagers)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3);
  let best: Plan | undefined;
  const currentWagers = positions.get(owner) ?? [];
  const current =
    currentWagers.length && self.stake >= minimum
      ? { wagers: currentWagers, score: grade(currentWagers) }
      : undefined;
  for (let index = 0; index < limit; index++) {
    if (!hasTime()) return;
    if (targetWagers.length && index % 3 === 0) {
      const wager = targetWagers[Math.floor(random() * targetWagers.length)];
      const score = grade([wager]);
      if (!best || score > best.score) best = { wagers: [wager], score };
    }
    const fraction = index % 7 === 0 ? 1 : preferredShare * (0.55 + random());
    // 全額と最低BET額は、そのまま置く。割合で出す額は、5の倍数にする。
    const portion = fraction >= 1 ? assets : floorToUnit(fraction * assets, AUTO_AMOUNT_UNIT);
    const amount = Math.max(minimum, Math.min(assets, portion));
    const targetCount = Math.min(
      Math.ceil(amount / AUTO_AMOUNT_UNIT),
      index % 5 === 0 ? 1 : index % 5 === 4 ? 3 : trait.spread,
    );
    const wagers: NpcWager[] = [];
    let remaining = amount;
    for (let slot = 0; slot < targetCount && remaining > 0; slot++) {
      const preferJewel = jewels.length > 0 && slot === 0 && random() < ranking!.jewelPreference!;
      const preferred = preferJewel
        ? jewels
        : (index + slot) % 7 === 0
          ? valid
          : random() < trait.inside
            ? inside
            : outside;
      const allowed = compatibleAutoBetTargets(preferred, wagers, variant);
      const pool = allowed.length ? allowed : compatibleAutoBetTargets(valid, wagers, variant);
      const mirror = slot === 0 && index < observed.length ? observed[index].betId : undefined;
      const betId =
        mirror && pool.some((bet) => bet.id === mirror)
          ? mirror
          : pool[Math.floor(random() * pool.length)]?.id;
      if (!betId) break;
      if (wagers.some((wager) => wager.betId === betId)) continue;
      const share =
        slot === targetCount - 1
          ? remaining
          : Math.min(
              remaining,
              Math.max(
                AUTO_AMOUNT_UNIT,
                floorToUnit(remaining * (0.3 + random() * 0.4), AUTO_AMOUNT_UNIT),
              ),
            );
      remaining -= share;
      wagers.push({ betId, amount: share });
    }
    if (!wagers.length) continue;
    wagers[0].amount += remaining;
    const score = grade(wagers) + random() * 0.26;
    if (!best || score > best.score) best = { wagers, score };
  }
  return best ? { best, current: current || undefined } : undefined;
}
