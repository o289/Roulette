import type {
  BluffEvidence,
  BluffVote,
} from "../../../../shared/game-modes/bluff.ts";
import { compatibleAutoBetTargets } from "../../../../shared/game-modes/roulette-rules.ts";
import type { NpcPersonality } from "../../../../shared/game-modes/npc.ts";
import { boardBets } from "../../../../src/game/board/board-model.ts";
import type { ChipOwner } from "../../../../src/game/state/chip-model.ts";
import {
  aggregateNpcBets,
  type NpcDecision,
} from "../deathmatch/npc-strategy.ts";
import { chooseSimplePlan } from "../simple/npc-strategy.ts";

const profile = {
  cautious: { stake: 0.1, concealment: 0.23, risk: 0.15, suspicion: 0.6 },
  balanced: { stake: 0.2, concealment: 0.3, risk: 0.32, suspicion: 0.51 },
  aggressive: { stake: 0.38, concealment: 0.15, risk: 0.7, suspicion: 0.4 },
  gambler: { stake: 0.58, concealment: 0.36, risk: 0.85, suspicion: 0.46 },
  strategic: { stake: 0.25, concealment: 0.28, risk: 0.36, suspicion: 0.43 },
};

export function chooseInnocentPlan(
  input: NpcDecision,
  random: () => number,
  limit: number,
  hasTime: () => boolean,
) {
  // 誤投票のときは的中配当を保持できないため、通常のSIMPLEより元手を守る。
  const expectedPayoutRetention = 0.65 + profile[input.personality].risk * 0.25;
  return chooseSimplePlan(
    input,
    random,
    limit,
    hasTime,
    expectedPayoutRetention,
  );
}

export function chooseLiarPlan(
  input: NpcDecision,
  pocket: number,
  history: readonly (readonly BluffEvidence[])[],
  random: () => number,
) {
  const player = input.match.players[input.owner];
  if (!player || player.eliminated || player.confirmed || player.assets <= 0)
    return;
  const { owner, variant, personality, bets, match } = input;
  const traits = profile[personality];
  const minimum = Math.min(match.minimumBet, player.assets);
  const lead = Math.max(
    player.assets,
    ...Object.values(match.players).map((rival) => rival.assets),
  );
  const distance = (lead - player.assets) / lead;
  const remaining = Math.max(
    1,
    (match.competition?.roundLimit ?? 1) - match.roundNumber + 1,
  );
  const wagers = aggregateNpcBets(bets).get(owner) ?? [];
  const valid = compatibleAutoBetTargets(boardBets(variant), [], variant);
  const previous = history.flatMap(
    (round) => round.find((row) => row.owner === owner)?.bets ?? [],
  );
  const typical = new Set(previous.map(({ id }) => id));
  const observed = new Set(
    bets.filter((bet) => bet.owner !== owner).map(({ betId }) => betId),
  );
  const disguise = random() < traits.concealment;
  const pool = valid.filter((bet) => bet.numbers.includes(pocket) !== disguise);
  const graded = pool
    .map((bet) => {
      const risk =
        bet.numbers.length === 1 ? 1 : 1 / Math.sqrt(bet.numbers.length);
      const suspicion = risk * (1 - traits.risk) * 2;
      const payoff = Math.log1p(bet.multiplier) * traits.risk;
      const familiarity =
        Number(typical.has(bet.id)) * 0.65 +
        Number(observed.has(bet.id)) * 0.22;
      return { bet, score: payoff - suspicion + familiarity + random() * 0.7 };
    })
    .sort((a, b) => b.score - a.score);
  const candidate = graded[0];
  if (!candidate) return chooseSimplePlan(input, random, 42, () => true);
  const amount = Math.max(
    minimum,
    Math.min(
      player.assets,
      Math.floor(
        player.assets *
          (traits.stake + distance * 0.3 + (distance / remaining) * 0.2),
      ),
    ),
  );
  const current =
    wagers.length && player.stake >= minimum
      ? { wagers, score: candidate.score }
      : undefined;
  return {
    best: {
      wagers: [{ betId: candidate.bet.id, amount }],
      score: candidate.score,
    },
    current,
  };
}

export function inferBluffVote(
  owner: ChipOwner,
  personality: NpcPersonality,
  evidence: readonly BluffEvidence[],
  history: readonly (readonly BluffEvidence[])[],
  always: boolean,
  random: () => number,
): BluffVote {
  const stakes = evidence.map((row) => row.stake).sort((a, b) => a - b);
  const median = stakes[Math.floor(stakes.length / 2)] ?? 0;
  const ranked = evidence
    .filter((row) => row.owner !== owner)
    .map((row) => {
      const past = history.flatMap((round) =>
        round.filter((sample) => sample.owner === row.owner),
      );
      const baseline = past.length
        ? past.reduce((total, sample) => total + sample.stake, 0) / past.length
        : row.stake;
      const historicalPositions = new Set(
        past.flatMap((sample) => sample.bets.map((bet) => bet.id)),
      );
      const unusual = past.length
        ? row.bets.filter((bet) => !historicalPositions.has(bet.id)).length /
          Math.max(1, row.bets.length)
        : 0;
      const hit = row.bets.reduce(
        (score, bet) =>
          score +
          (bet.payout
            ? ((1 - bet.chance) * bet.stake) / Math.max(1, row.stake)
            : 0),
        0,
      );
      const change = Math.min(
        1,
        Math.abs(row.stake - baseline) / Math.max(1, baseline),
      );
      // 周りより極端に少ない額を外した人は、わざと外したうそつきかもしれない。
      const tinyMiss = row.payout === 0 && row.stake * 4 <= median ? 0.52 : 0;
      const score =
        tinyMiss +
        hit * 0.64 +
        change * 0.15 +
        unusual * 0.12 +
        Math.min(1, row.edits / 5) * 0.05 +
        Math.min(1, row.payout / Math.max(1, row.stake) / 36) * 0.11 +
        random() * 0.08;
      return { owner: row.owner, score };
    })
    .sort((a, b) => b.score - a.score);
  const candidate = ranked[0];
  return candidate &&
    (always || candidate.score >= profile[personality].suspicion)
    ? candidate.owner
    : null;
}
