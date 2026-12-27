import { BLUFF_TIMING, type BluffVote } from "../../../../shared/games/roulette/modes/bluff.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { RoomRound } from "../../../../shared/games/roulette/roulette-protocol.ts";
import { MAX_SETTLEMENT_WAIT_MS } from "../../../../shared/round-timing.ts";
import { chipValue } from "../../../../shared/games/common/state/chip-exchange.ts";
import { inferBluffVote } from "../../games/roulette/modes/bluff/npc-strategy.ts";
import {
  collectEvidence,
  pickLiar,
  settleBluff,
  type BluffRound,
  type PreparedSpin,
} from "../../games/roulette/modes/bluff/round.ts";
import type { CancelTimer } from "../../ports/scheduler.ts";
import type { RoundAction } from "./round.ts";
import type { RoomContext, Seat } from "./context.ts";

type BluffDependencies = {
  advance(action: RoundAction): RoomRound | null;
  awaitingPlaybackCount(): number;
  scheduleDeadline(): void;
};

/** BLUFFの段階の進行。配当と開票の計算は games/roulette/modes/bluff にある。 */
export function createBluffFlow(
  context: RoomContext,
  { advance, awaitingPlaybackCount, scheduleDeadline }: BluffDependencies,
) {
  const { state, now, random, npcRandom, publishState, livePlayers, rouletteVariant } = context;
  let cancelBluff: CancelTimer | undefined;

  function prepareBluffRound() {
    const settings = state.room?.settings;
    if (settings?.mode !== "bluff") return;
    const previous = state.bluff;
    state.bluff = {
      since: now(),
      liar: pickLiar(livePlayers(), settings.values.liarFrequency === 1, random),
      votes: {},
      edits: {},
      evidence: [],
      history: previous?.evidence.length
        ? [...previous.history.slice(-15), previous.evidence]
        : (previous?.history ?? []),
    };
    state.round = { id: state.round.id, phase: "bluffPreparing" };
    if (state.deathmatch) state.deathmatch = { ...state.deathmatch, endsAt: null };
    state.wheel = null;
    context.driver()?.prepareBluff?.(state.round.id);
  }

  /** 回転の後、手がかりを集めて話し合いを始める。 */
  function startDiscussion() {
    const { bluff, round } = state;
    if (!bluff || round.phase !== "result") return;
    bluff.evidence = collectEvidence(
      livePlayers(),
      state.ledger.bets,
      round.number,
      rouletteVariant(),
      bluff.edits,
    );
    bluff.since = now();
    state.round = { ...round, phase: "bluffDiscussion" };
    scheduleBluff();
    publishState();
  }

  function bluffFunds({ evidence }: Pick<BluffRound, "evidence">) {
    return Object.fromEntries(
      evidence.map(({ owner }) => [owner, chipValue(state.ledger.wallets[owner].held)]),
    );
  }

  function bluffTransitionTime() {
    const phase = state.round.phase;
    const since = state.bluff?.since;
    if (since === undefined) return;
    const duration =
      phase === "bluffRole"
        ? BLUFF_TIMING.role
        : phase === "bluffDiscussion"
          ? BLUFF_TIMING.discussion
          : phase === "bluffVotes"
            ? BLUFF_TIMING.votes
            : phase === "bluffIdentity"
              ? BLUFF_TIMING.identity
              : undefined;
    return duration === undefined ? undefined : since + duration;
  }

  function scheduleBluff() {
    cancelBluff?.();
    const time = bluffTransitionTime();
    const { id, phase } = state.round;
    if (time !== undefined)
      cancelBluff = context
        .driver()
        ?.after(Math.max(0, time - now()), () => expireBluff(id, phase));
  }

  function expireBluff(id: number, phase: RoomRound["phase"]) {
    const { bluff, round, deathmatch: match } = state;
    const settings = state.room?.settings;
    if (
      context.isDeleted() ||
      !bluff ||
      !match ||
      settings?.mode !== "bluff" ||
      round.id !== id ||
      round.phase !== phase
    )
      return;
    const time = bluffTransitionTime();
    if (time === undefined) return;
    if (now() < time) {
      scheduleBluff();
      return;
    }
    bluff.since = now();
    if (round.phase === "bluffRole") {
      state.round = { id, phase: "open" };
      state.deathmatch = {
        ...match,
        endsAt: now() + settings.values.betDurationSeconds * 1000,
      };
      scheduleDeadline();
    } else if (round.phase === "bluffDiscussion") {
      state.round = { ...round, phase: "bluffVoting" };
      const always = settings.values.liarFrequency === 1;
      for (const owner of livePlayers()) {
        const personality = state.npcs?.[owner]?.personality;
        if (!personality) continue;
        const choice = inferBluffVote(
          owner,
          personality,
          bluff.evidence,
          bluff.history,
          always,
          npcRandom,
        );
        bluff.votes[owner] = { choice, confirmed: true };
      }
      if (livePlayers().every((owner) => bluff.votes[owner]?.confirmed)) {
        closeBluffVoting();
        return;
      }
    } else if (round.phase === "bluffVotes") {
      bluff.results = settleBluff(bluff, bluffFunds(bluff));
      state.round = { ...round, phase: "bluffIdentity" };
      scheduleBluff();
    } else if (round.phase === "bluffIdentity") {
      if (advance("settle")) {
        if (awaitingPlaybackCount() === 0) advance("next");
        else
          cancelBluff = context.driver()?.after(MAX_SETTLEMENT_WAIT_MS, () => {
            if (state.round.id === id) advance("next");
          });
      }
      return;
    }
    publishState();
  }

  function closeBluffVoting(sender?: Seat, accepted?: "confirmBluffVote" | "closeBluffVote") {
    const { bluff, round } = state;
    if (!bluff || round.phase !== "bluffVoting") return false;
    for (const { owner } of bluff.evidence) {
      if (!bluff.votes[owner]?.confirmed)
        bluff.votes[owner] = {
          choice: bluff.votes[owner]?.choice ?? null,
          confirmed: true,
        };
    }
    bluff.since = now();
    state.round = { ...round, phase: "bluffVotes" };
    scheduleBluff();
    publishState(sender, accepted);
    return true;
  }

  function changeBluffVote(
    seat: Seat,
    command: "selectBluffVote" | "confirmBluffVote",
    choice?: BluffVote,
  ) {
    const { bluff } = state;
    const roster = livePlayers();
    const owner = seat.owner;
    if (
      !bluff ||
      state.round.phase !== "bluffVoting" ||
      !roster.includes(owner) ||
      bluff.votes[owner]?.confirmed
    )
      return false;
    if (command === "selectBluffVote") {
      if (
        choice === undefined ||
        (choice !== null && (choice === owner || !roster.includes(choice)))
      )
        return false;
      bluff.votes[owner] = { choice, confirmed: false };
    } else {
      const vote = bluff.votes[owner];
      if (!vote) return false;
      vote.confirmed = true;
      if (roster.every((player) => bluff.votes[player]?.confirmed))
        return closeBluffVoting(seat, command);
    }
    publishState(seat, command);
    return true;
  }

  /** 抜けた参加者への未確定の票を取り消す。全員確定になって開票した場合は true。 */
  function removeVotesFor(owner: ChipOwner) {
    if (state.round.phase !== "bluffVoting" || !state.bluff) return false;
    for (const vote of Object.values(state.bluff.votes)) {
      if (!vote.confirmed && vote.choice === owner) vote.choice = null;
    }
    if (!livePlayers().every((player) => state.bluff?.votes[player]?.confirmed)) return false;
    closeBluffVoting();
    return true;
  }

  return {
    removeVotesFor,
    prepareBluffRound,
    startDiscussion,
    bluffFunds,
    bluffTransitionTime,
    scheduleBluff,
    expireBluff,
    closeBluffVoting,
    changeBluffVote,
    /** 予約した段階の切り替えを取り消す。 */
    stopBluff: () => cancelBluff?.(),
    bluffSpin: (id: number) => (state.round.id === id ? state.bluff?.spin : undefined),
    acceptBluffSpin(id: number, spin: PreparedSpin) {
      if (
        context.isDeleted() ||
        id !== state.round.id ||
        state.round.phase !== "bluffPreparing" ||
        !state.bluff
      )
        return;
      state.bluff.spin = spin;
      state.bluff.since = now();
      state.round = { id, phase: "bluffRole" };
      publishState();
      scheduleBluff();
    },
    rejectBluffSpin(id: number) {
      if (context.isDeleted() || id !== state.round.id || state.round.phase !== "bluffPreparing")
        return;
      state.round = { id, phase: "retry" };
      publishState();
    },
    /** 投票の受付。受け付けられない場合は false。 */
    handleBluffCommand(
      seat: Seat,
      command:
        | { type: "selectBluffVote"; choice: BluffVote }
        | { type: "confirmBluffVote" }
        | { type: "closeBluffVote" },
      isHost: boolean,
    ) {
      if (command.type === "closeBluffVote")
        return Boolean(
          isHost &&
          state.bluff &&
          now() - state.bluff.since >= BLUFF_TIMING.hostClose &&
          closeBluffVoting(seat, command.type),
        );
      return changeBluffVote(
        seat,
        command.type,
        command.type === "selectBluffVote" ? command.choice : undefined,
      );
    },
  };
}
