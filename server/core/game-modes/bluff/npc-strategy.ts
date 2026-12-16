import type { BluffEvidence, BluffVote } from '../../../../shared/game-modes/bluff.ts';
import { compatibleAutoBetTargets } from '../../../../shared/game-modes/roulette-rules.ts';
import type { NpcPersonality } from '../../../../shared/game-modes/npc.ts';
import { boardBets } from '../../../../src/game/board/board-model.ts';
import type { ChipOwner } from '../../../../src/game/state/chip-model.ts';
import { aggregateNpcBets, type NpcDecision } from '../deathmatch/npc-strategy.ts';
import { chooseSimplePlan } from '../simple/npc-strategy.ts';

const profile = {
  cautious: { stake: .10, concealment: .23, risk: .15, suspicion: .60 },
  balanced: { stake: .20, concealment: .30, risk: .32, suspicion: .51 },
  aggressive: { stake: .38, concealment: .15, risk: .70, suspicion: .40 },
  gambler: { stake: .58, concealment: .36, risk: .85, suspicion: .46 },
  strategic: { stake: .25, concealment: .28, risk: .36, suspicion: .43 },
};

export function chooseInnocentPlan(input: NpcDecision, random: () => number, limit: number, hasTime: () => boolean) {
  // 誤投票のときは的中配当を保持できないため、通常のSIMPLEより元手を守る。
  const expectedPayoutRetention = .65 + profile[input.personality].risk * .25;
  return chooseSimplePlan(input, random, limit, hasTime, expectedPayoutRetention);
}

export function chooseLiarPlan(input: NpcDecision, pocket: number, history: readonly (readonly BluffEvidence[])[],
  random: () => number) {
  const player = input.match.players[input.owner];
  if (!player || player.eliminated || player.confirmed || player.assets <= 0) return;
  const { owner, variant, personality, bets, match } = input;
  const traits = profile[personality];
  const minimum = Math.min(match.minimumBet, player.assets);
  const lead = Math.max(player.assets, ...Object.values(match.players).map((rival) => rival.assets));
  const distance = (lead - player.assets) / lead;
  const remaining = Math.max(1, (match.competition?.roundLimit ?? 1) - match.roundNumber + 1);
  const wagers = aggregateNpcBets(bets).get(owner) ?? [];
  const valid = compatibleAutoBetTargets(boardBets(variant), [], variant);
  const previous = history.flatMap((round) => round.find((row) => row.owner === owner)?.bets ?? []);
  const typical = new Set(previous.map(({ id }) => id));
  const observed = new Set(bets.filter((bet) => bet.owner !== owner).map(({ betId }) => betId));
  const disguise = random() < traits.concealment;
  const pool = valid.filter((bet) => bet.numbers.includes(pocket) !== disguise);
  const graded = pool.map((bet) => {
    const risk = bet.numbers.length === 1 ? 1 : 1 / Math.sqrt(bet.numbers.length);
    const suspicion = risk * (1 - traits.risk) * 2;
    const payoff = Math.log1p(bet.multiplier) * traits.risk;
    const familiarity = Number(typical.has(bet.id)) * .65 + Number(observed.has(bet.id)) * .22;
    return { bet, score: payoff - suspicion + familiarity + random() * .7 };
  }).sort((a, b) => b.score - a.score);
  const candidate = graded[0];
  if (!candidate) return chooseSimplePlan(input, random, 42, () => true);
  const amount = Math.max(minimum, Math.min(player.assets,
    Math.floor(player.assets * (traits.stake + distance * .30 + distance / remaining * .20))));
  const current = wagers.length && player.stake >= minimum ? { wagers, score: candidate.score } : undefined;
  return { best: { wagers: [{ betId: candidate.bet.id, amount }], score: candidate.score }, current };
}

export function inferBluffVote(owner: ChipOwner, personality: NpcPersonality, evidence: readonly BluffEvidence[],
  history: readonly (readonly BluffEvidence[])[], always: boolean, random: () => number): BluffVote {
  const ranked = evidence.filter((row) => row.owner !== owner).map((row) => {
    const past = history.flatMap((round) => round.filter((sample) => sample.owner === row.owner));
    const baseline = past.length ? past.reduce((total, sample) => total + sample.stake, 0) / past.length : row.stake;
    const historicalPositions = new Set(past.flatMap((sample) => sample.bets.map((bet) => bet.id)));
    const unusual = past.length ? row.bets.filter((bet) => !historicalPositions.has(bet.id)).length / Math.max(1, row.bets.length) : 0;
    const hit = row.bets.reduce((score, bet) =>
      score + (bet.payout ? (1 - bet.chance) * bet.stake / Math.max(1, row.stake) : 0), 0);
    const change = Math.min(1, Math.abs(row.stake - baseline) / Math.max(1, baseline));
    const score = hit * .64 + change * .15 + unusual * .12
      + Math.min(1, row.edits / 5) * .05 + Math.min(1, row.payout / Math.max(1, row.stake) / 36) * .11 + random() * .08;
    return { owner: row.owner, score };
  }).sort((a, b) => b.score - a.score);
  const candidate = ranked[0];
  return candidate && (always || candidate.score >= profile[personality].suspicion) ? candidate.owner : null;
}
