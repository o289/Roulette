import type { BluffEvidence, BluffView, BluffVote } from "../../../../shared/game-modes/bluff.ts";
import { pocketOrder, type RouletteVariant } from "../../../../shared/roulette.ts";
import { getBoardBet } from "../../../../src/game/board/board-model.ts";
import type { PlacedBetChip } from "../../../../src/game/state/board-bets.ts";
import type { ChipOwner } from "../../../../src/game/state/chip-model.ts";
import {
  makeDenominations,
  type SettlementPlan,
} from "../../../../src/game/state/roulette-settlement.ts";
import { aggregateNpcBets } from "../deathmatch/npc-strategy.ts";

export type PreparedSpin = { seed: number; pocket: number };
export type BluffRound = {
  since: number;
  liar: ChipOwner | null;
  spin?: PreparedSpin;
  votes: Partial<Record<ChipOwner, { choice: BluffVote; confirmed: boolean }>>;
  edits: Partial<Record<ChipOwner, number>>;
  evidence: readonly BluffEvidence[];
  history: readonly (readonly BluffEvidence[])[];
};

export function pickLiar(
  owners: readonly ChipOwner[],
  always: boolean,
  random: () => number,
): ChipOwner | null {
  return owners.length && (always || random() < 0.75)
    ? owners[Math.floor(random() * owners.length)]
    : null;
}

export function judgeBluff(round: BluffRound) {
  const votes = round.evidence.map(({ owner }) => ({
    owner,
    choice: round.votes[owner]?.choice ?? null,
  }));
  const correct = votes
    .filter(({ owner, choice }) => owner !== round.liar && choice === round.liar)
    .map(({ owner }) => owner);
  const wrong = votes
    .filter(({ owner, choice }) => owner !== round.liar && choice !== round.liar)
    .map(({ owner }) => owner);
  return { votes, correct, wrong };
}

export function publicBluff(
  round: BluffRound,
  phase: string,
  owner: ChipOwner,
  active: boolean,
): BluffView | undefined {
  const { since, liar, spin, evidence, votes } = round;
  if (phase === "bluffRole")
    return {
      stage: "role",
      since,
      ...(active && {
        role: owner === liar ? "liar" : "innocent",
        ...(owner === liar && { pocket: spin?.pocket }),
      }),
    };
  if (phase === "open" && active && owner === liar && spin)
    return { stage: "betting", pocket: spin.pocket };
  if (phase === "bluffDiscussion") return { stage: "discussion", since };
  if (phase === "bluffVoting")
    return {
      stage: "voting",
      since,
      evidence,
      confirmed: evidence
        .filter(({ owner: seat }) => votes[seat]?.confirmed)
        .map(({ owner: seat }) => seat),
      ...(active && votes[owner] && { choice: votes[owner].choice }),
    };
  if (phase === "bluffVotes") return { stage: "votes", since, votes: judgeBluff(round).votes };
  if (phase === "bluffIdentity") {
    const { correct, wrong } = judgeBluff(round);
    return { stage: "identity", since, liar, correct, wrong };
  }
}

export function collectEvidence(
  owners: readonly ChipOwner[],
  bets: readonly PlacedBetChip[],
  pocket: number,
  variant: RouletteVariant,
  edits: BluffRound["edits"],
): readonly BluffEvidence[] {
  const byOwner = aggregateNpcBets(bets);
  const size = pocketOrder(variant).length;
  return owners.map((owner) => {
    const positions = (byOwner.get(owner) ?? []).map(({ betId, amount }) => {
      const bet = getBoardBet(betId, variant)!;
      return {
        id: bet.id,
        label: bet.label,
        stake: amount,
        chance: bet.numbers.length / size,
        payout: bet.numbers.includes(pocket) ? amount * (bet.multiplier + 1) : 0,
      };
    });
    return {
      owner,
      bets: positions,
      edits: edits[owner] ?? 0,
      stake: positions.reduce((sum, bet) => sum + bet.stake, 0),
      payout: positions.reduce((sum, bet) => sum + bet.payout, 0),
    };
  });
}

export function distributeBluff(round: BluffRound, normal: SettlementPlan): SettlementPlan {
  const { correct, wrong } = judgeBluff(round);
  const gross = (owner: ChipOwner) =>
    round.evidence.find((item) => item.owner === owner)?.payout ?? 0;
  const groups = new Map(normal.losing.map(({ bet, coins }) => [bet.id, { bet, coins }]));
  for (const { bet, players } of normal.winning) {
    groups.set(bet.id, { bet, coins: players.flatMap(({ stake }) => stake) });
  }
  const receipts = new Map<ChipOwner, number>();
  for (const owner of correct) receipts.set(owner, gross(owner));
  const incorrect = wrong.reduce((sum, owner) => sum + gross(owner), 0);
  const split = round.liar === null ? incorrect : gross(round.liar);
  if (correct.length) {
    const share = Math.floor(split / correct.length);
    for (const owner of correct) receipts.set(owner, gross(owner) + share);
  }
  if (round.liar !== null) receipts.set(round.liar, incorrect + (correct.length ? 0 : split));
  return {
    losing: [...groups.values()],
    winning: [],
    directPayouts: [...receipts]
      .filter(([, amount]) => amount > 0)
      .map(([owner, amount]) => ({ owner, amount, values: makeDenominations(amount) })),
  };
}
