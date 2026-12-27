import { pocketOrder } from "../../../../shared/games/common/roulette.ts";
import type { DeathmatchState } from "../../../../shared/games/roulette/public-room-state.ts";
import type { RoomRound } from "../../../../shared/games/roulette/roulette-protocol.ts";
import {
  ELIMINATION_MS,
  FINAL_ROUND_MS,
  SHOWDOWN_MS,
  STANDINGS_MS,
} from "../../../../shared/round-timing.ts";
import { createPlayerRound } from "../../../../shared/games/common/state/player-chip-wallet.ts";
import type { WheelPhysicsState } from "../../../../shared/games/common/wheel/wheel-physics.ts";
import { distributeBluff, type BluffRound } from "../../game-modes/bluff/round.ts";
import { participants } from "../../game-modes/deathmatch/rules.ts";
import { recordSettlement } from "../../game-modes/deathmatch/statistics.ts";
import { recordJewel } from "../../game-modes/jewel-race/rules.ts";
import { continuePractice } from "../../game-modes/practice/rules.ts";
import { openRankedRound } from "../../game-modes/ranked/rules.ts";
import { settleGameMode } from "../../game-modes/registry.ts";
import type { CancelTimer } from "../../ports/scheduler.ts";
import { prepareSettlement, settleBets } from "../../room/bets.ts";
import { advanceRound, type RoundAction } from "../../room/round.ts";
import { broadcast } from "../../websocket/broadcast.ts";
import type { RoomContext, Seat } from "./context.ts";

type MatchDependencies = {
  scheduleDeadline(): void;
  prepareBluffRound(): void;
  startDiscussion(): void;
  bluffFunds(bluff: BluffRound): Record<string, number>;
};

/** 回の段階を進める。精算、脱落、順位の演出、試合の終了。 */
export function createMatchFlow(
  context: RoomContext,
  { scheduleDeadline, prepareBluffRound, startDiscussion, bluffFunds }: MatchDependencies,
) {
  const { state, seats, now, publishState, rouletteVariant } = context;
  /** 精算の演出が終わったと知らせてくるのを待っている参加者。 */
  const awaitingPlayback = new Set<Seat>();
  let cancelElimination: CancelTimer | undefined;
  let cancelPresentation: CancelTimer | undefined;

  function scheduleElimination() {
    cancelElimination?.();
    const event = state.deathmatch?.elimination;
    if (!event || state.round.phase !== "elimination") return;
    cancelElimination = context
      .driver()
      ?.after(Math.max(0, event.endsAt - now()), () => expireElimination(event.id));
  }

  function expireElimination(id: number) {
    const match = state.deathmatch;
    const event = match?.elimination;
    const settings = state.room?.settings;
    if (
      context.isDeleted() ||
      !match ||
      !event ||
      event.id !== id ||
      !settings ||
      settings.mode === "practice" ||
      state.round.phase !== "elimination"
    )
      return;
    if (now() < event.endsAt) {
      scheduleElimination();
      return;
    }

    const { elimination: _, ...completed } = match;
    if (completed.competition) {
      state.round = beginStandings(completed, state.round);
      schedulePresentation();
    } else if (match.result) {
      finishMatch(completed);
    } else {
      state.round = { id: id + 1, phase: "open" };
      state.deathmatch = {
        ...completed,
        endsAt: now() + settings.values.betDurationSeconds * 1000,
      };
      scheduleDeadline();
    }
    publishState();
  }

  function finishMatch(match: DeathmatchState) {
    state.round = { ...state.round, phase: "finished" };
    state.room = { ...state.room!, phase: "finished" };
    state.deathmatch = { ...match, endsAt: null, finishedAt: now() };
  }

  function beginStandings(
    match: DeathmatchState,
    round: { id: number; number: number },
  ): RoomRound {
    const { pendingPresentation, ...competition } = match.competition!;
    const start = now();
    state.deathmatch = {
      ...match,
      competition: {
        ...competition,
        presentation: {
          ...pendingPresentation!,
          startsAt: start,
          endsAt: start + STANDINGS_MS,
        },
      },
    };
    return { ...round, phase: "presentation" };
  }

  function schedulePresentation() {
    cancelPresentation?.();
    const event = state.deathmatch?.competition?.presentation;
    if (context.isDeleted() || state.round.phase !== "presentation" || !event) return;
    cancelPresentation = context
      .driver()
      ?.after(Math.max(0, event.endsAt - now()), () => expirePresentation(event.id));
  }

  function expirePresentation(id: number) {
    const match = state.deathmatch;
    const competition = match?.competition;
    const settings = state.room?.settings;
    if (
      context.isDeleted() ||
      state.round.phase !== "presentation" ||
      !match ||
      !competition?.presentation ||
      competition.presentation.id !== id ||
      !settings ||
      settings.mode === "practice"
    )
      return;
    const { presentation, ...completed } = competition;
    if (now() < presentation.endsAt) {
      schedulePresentation();
      return;
    }
    if (match.result) {
      finishMatch({ ...match, competition: completed });
    } else if (
      presentation.kind === "standings" &&
      match.roundNumber + 1 === competition.roundLimit
    ) {
      const startsAt = now();
      state.round = { ...state.round };
      state.deathmatch = {
        ...match,
        competition: {
          ...completed,
          presentation: {
            kind: "finalRound",
            id,
            startsAt,
            endsAt: startsAt + FINAL_ROUND_MS,
          },
        },
      };
      schedulePresentation();
    } else {
      state.round = { id: id + 1, phase: "open" };
      state.deathmatch = openRankedRound(
        { ...match, competition: completed },
        now() + settings.values.betDurationSeconds * 1000,
      );
      if (settings.mode === "bluff") prepareBluffRound();
      scheduleDeadline();
    }
    publishState();
  }

  function advance(action: RoundAction, sender?: Seat) {
    if (context.isDeleted()) return null;
    const previous = state.round;
    let next = advanceRound(previous, action, state.wheel?.result ?? null);
    if (!next) return null;
    if (action === "result" && next.phase === "result" && state.deathmatch?.competition?.jewels) {
      state.deathmatch = recordJewel(state.deathmatch, next.id, next.number, now());
    }
    if (action === "settle" && next.phase === "settling") {
      const normal = prepareSettlement(state.ledger, next.number, rouletteVariant());
      state.settlement = state.bluff
        ? distributeBluff(state.bluff, normal, bluffFunds(state.bluff))
        : normal;
      for (const seat of seats.values()) {
        if (seat.send) awaitingPlayback.add(seat);
      }
    }
    if (action === "next" && state.settlement) {
      const settlement = state.settlement;
      if (state.practice) {
        state.ledger = createPlayerRound();
        state.practice = continuePractice(state.practice);
      } else {
        state.ledger = settleBets(state.ledger, settlement);
      }
      state.settlement = null;
      awaitingPlayback.clear();
      const settings = state.room?.settings;
      if (
        state.deathmatch &&
        settings &&
        settings.mode !== "practice" &&
        previous.phase === "settling"
      ) {
        const before = state.deathmatch;
        const startsAt = now();
        const after = settleGameMode(settings, before, state.ledger, previous.id, startsAt);
        const roster = participants(after);
        const eliminated = roster
          .filter(([owner, player]) => player.eliminated && !before.players[owner]?.eliminated)
          .map(([owner]) => owner);
        state.deathmatch = after;
        state.statistics = recordSettlement(
          state.statistics,
          before,
          after,
          settlement,
          settings.values.initialFunds,
        );
        if (eliminated.length) {
          const survivors = roster.length - roster.filter(([, player]) => player.eliminated).length;
          const endsAt = startsAt + ELIMINATION_MS + (survivors === 0 ? SHOWDOWN_MS : 0);
          state.deathmatch = {
            ...after,
            endsAt: null,
            elimination: {
              id: previous.id,
              startsAt,
              endsAt,
              eliminated,
              survivors,
            },
          };
          next = { ...previous, phase: "elimination" };
        } else if (after.competition) {
          next = beginStandings(after, previous);
        }
      }
    }
    if (action === "spin") state.wheel = null;
    state.round = next;
    if (action === "next") {
      scheduleDeadline();
      scheduleElimination();
      schedulePresentation();
    }
    publishState(sender, sender ? "start" : undefined);
    return next;
  }

  return {
    awaitingPlayback,
    advance,
    scheduleElimination,
    expireElimination,
    schedulePresentation,
    expirePresentation,
    /** 予約した脱落と順位の演出を取り消す。 */
    stopPresentation() {
      cancelElimination?.();
      cancelPresentation?.();
    },
    beginSettlement() {
      const { bluff, round } = state;
      if (bluff) {
        if (context.isDeleted() || round.phase !== "result") return false;
        startDiscussion();
        return false;
      }
      const active = advance("settle");
      if (!active) return false;
      if (awaitingPlayback.size === 0) {
        advance("next");
        return false;
      }
      return true;
    },
    expireSettlement(roundId: number) {
      if (state.round.id === roundId) advance("next");
    },
    publishWheel(roundId: number, frame: WheelPhysicsState) {
      if (
        context.isDeleted() ||
        state.round.phase !== "spinning" ||
        state.round.id !== roundId ||
        state.wheel?.finished
      )
        return;
      if (
        frame.finished &&
        (frame.result === null || !pocketOrder(rouletteVariant()).includes(frame.result))
      ) {
        throw new RangeError("Invalid winning pocket for the table");
      }
      state.wheel = frame;
      broadcast(seats.values(), () => ({ type: "wheel", roundId, frame }));
    },
    failSpin(roundId: number) {
      if (
        context.isDeleted() ||
        state.round.phase !== "spinning" ||
        state.round.id !== roundId ||
        state.wheel?.finished
      )
        return;
      state.round = { id: roundId, phase: "retry" };
      publishState();
    },
  };
}
