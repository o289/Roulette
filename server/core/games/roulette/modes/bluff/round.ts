import type {
  BluffEvidence,
  BluffResult,
  BluffView,
  BluffVote,
} from "../../../../../../shared/games/roulette/modes/bluff.ts";
import {
  pocketOrder,
  type RouletteVariant,
} from "../../../../../../shared/games/common/roulette.ts";
import { getBoardBet } from "../../../../../../shared/games/common/board/board-model.ts";
import type { PlacedBetChip } from "../../../../../../shared/games/common/state/board-bets.ts";
import {
  CHIP_AMOUNT_UNIT,
  floorToUnit,
  type ChipOwner,
} from "../../../../../../shared/games/common/state/chip-model.ts";
import {
  makeDenominations,
  type SettlementPlan,
} from "../../../../../../shared/games/common/state/roulette-settlement.ts";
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
  /** 正体発表で配る収支の内訳。 */
  results?: readonly BluffResult[];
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
    const { results = [] } = round;
    return {
      stage: "identity",
      since,
      liar,
      correct,
      wrong,
      evidence,
      results,
    };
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

/** 各席が持っている資産(賭けた分を除く)。追加の支払いは、この額まで。 */
export type BluffFunds = Partial<Record<ChipOwner, number>>;

/**
 * BLUFFの収支を決める。
 * - 非うそつきの成功: 配当に加えて、賭け金の半分を受け取る。
 * - 非うそつきの失敗: 配当と賭け金の大きい方の半分を失う。配当で足りない分は資産から払う。
 * - うそつき: 失敗した人が失った分を受け取る。当たり配当は、誰にも見破られない時だけ。
 * - うそつきがいない回: 失敗した人が失った分を、成功した人で等分する。
 */
export function settleBluff(round: BluffRound, available: BluffFunds): readonly BluffResult[] {
  const { correct, wrong } = judgeBluff(round);
  const lost = new Map(
    round.evidence
      .filter(({ owner }) => wrong.includes(owner))
      .map(({ owner, stake, payout }) => [
        owner,
        Math.min(
          floorToUnit(Math.max(stake, payout) / 2, CHIP_AMOUNT_UNIT),
          payout + (available[owner] ?? 0),
        ),
      ]),
  );
  const collected = [...lost.values()].reduce((sum, amount) => sum + amount, 0);
  const share =
    round.liar === null && correct.length
      ? floorToUnit(collected / correct.length, CHIP_AMOUNT_UNIT)
      : 0;
  return round.evidence.map(({ owner, stake, payout }) => {
    const transfer =
      owner === round.liar
        ? collected + (correct.length ? 0 : payout)
        : correct.includes(owner)
          ? payout + floorToUnit(stake / 2, CHIP_AMOUNT_UNIT) + share
          : payout - (lost.get(owner) ?? 0);
    return {
      owner,
      stake,
      payout,
      adjustment: transfer - payout,
      transfer,
      net: transfer - stake,
    };
  });
}

export function distributeBluff(
  round: BluffRound,
  normal: SettlementPlan,
  available: BluffFunds,
): SettlementPlan {
  const groups = new Map(normal.losing.map(({ bet, coins }) => [bet.id, { bet, coins }]));
  for (const { bet, players } of normal.winning) {
    groups.set(bet.id, { bet, coins: players.flatMap(({ stake }) => stake) });
  }
  const results = settleBluff(round, available);
  const moves = (sign: 1 | -1) =>
    results
      .filter(({ transfer }) => transfer * sign > 0)
      .map(({ owner, transfer }) => ({
        owner,
        amount: transfer * sign,
        values: makeDenominations(transfer * sign),
      }));
  return {
    losing: [...groups.values()],
    winning: [],
    directPayouts: moves(1),
    directCharges: moves(-1),
  };
}
