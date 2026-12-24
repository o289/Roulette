import { chipValue } from "../../../src/game/state/chip-exchange.ts";
import { BLUFF_TIMING, type BluffVote } from "../../../shared/game-modes/bluff.ts";
import { DEFAULT_ROULETTE_VARIANT, pocketOrder } from "../../../shared/roulette.ts";
import type { WheelPhysicsState } from "../../../src/game/wheel/wheel-physics.ts";
import {
  ELIMINATION_MS,
  FINAL_ROUND_MS,
  SHOWDOWN_MS,
  STANDINGS_MS,
  MAX_SETTLEMENT_WAIT_MS,
} from "../../../shared/round-timing.ts";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/game-modes/settings.ts";
import { requiredStake, type DeathmatchState } from "../../../shared/public-room-state.ts";
import type { RoomMessage, RoomRound } from "../../../shared/protocol.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../src/game/state/chip-model.ts";
import { recordSettlement } from "../game-modes/deathmatch/statistics.ts";
import {
  closeBetting,
  exchangeChips,
  fundStake,
  participants,
  updateStake,
} from "../game-modes/deathmatch/rules.ts";
import { chooseLiarPlan, inferBluffVote } from "../game-modes/bluff/npc-strategy.ts";
import {
  collectEvidence,
  distributeBluff,
  settleBluff,
  type BluffRound,
  pickLiar,
  type PreparedSpin,
} from "../game-modes/bluff/round.ts";
import { createNpcDirector } from "../game-modes/deathmatch/npc-director.ts";
import { chooseNpcPlan, type NpcWager } from "../game-modes/deathmatch/npc-strategy.ts";
import { openRankedRound } from "../game-modes/ranked/rules.ts";
import { recordJewel } from "../game-modes/jewel-race/rules.ts";
import {
  canClosePracticeBets,
  canEndPractice,
  confirmPracticeBet,
  continuePractice,
  endPracticeSettings,
} from "../game-modes/practice/rules.ts";
import { getServerGameModeRules, settleGameMode } from "../game-modes/registry.ts";
import { nextNpcNumber } from "./npc-roster.ts";
import type { RoomConnection, SendRoomMessage } from "../ports/connection.ts";
import type { CancelTimer, Scheduler } from "../ports/scheduler.ts";
import { broadcast } from "../websocket/broadcast.ts";
import { parseRoomRequest } from "../websocket/handle-message.ts";
import { applyBetCommand, canReleaseSeat, prepareSettlement, settleBets } from "./bets.ts";
import { createRoomState, resetGameToWaiting, roomSnapshot, type RoomState } from "./room-state.ts";
import { MATCH_CHIP_LIMIT } from "../../../shared/chip-limits.ts";
import { PRACTICE_CHIP_LIMIT } from "../../../shared/game-modes/practice.ts";
import { CASINO_GAMES } from "../../../shared/casino-games.ts";
import { confirmRoomSettings } from "./room-settings.ts";
import { createPlayerRound } from "../../../src/game/state/player-chip-wallet.ts";
import { advanceRound, type RoundAction } from "./round.ts";
import {
  createCasinoGameRooms,
  DEFAULT_CASINO_GAME_ID,
  type CasinoGameBindings,
} from "../casino-games/registry.ts";
import type { CasinoGameMember } from "../casino-games/game-room.ts";

type Seat = { owner: ChipOwner; token: string; send: SendRoomMessage | null };
const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];
type RoundDriver = {
  after: Scheduler["after"];
  playRound(roundId: number): void;
  cancelRound?(): void;
  prepareBluff?(roundId: number): void;
};

export function createRoom(
  state: RoomState = createRoomState(),
  save?: (state: RoomState) => void,
  {
    now = Date.now,
    random = Math.random,
    npcRandom = Math.random,
    onDelete,
    casinoGames = {},
  }: {
    now?: () => number;
    random?: () => number;
    npcRandom?: () => number;
    onDelete?: () => void;
    casinoGames?: CasinoGameBindings;
  } = {},
) {
  let deleted = false;
  let gameStartPending = false;
  const gameRooms = createCasinoGameRooms(
    {
      state,
      now,
      npcRandom,
      readDriver: () => driver,
      prepareRound(replay) {
        cancelBluff?.();
        if (replay) {
          driver?.cancelRound?.();
          awaitingPlayback.clear();
        }
        if (state.room?.settings.mode === "bluff") prepareBluffRound();
      },
      scheduleDeadline,
    },
    casinoGames,
  );
  const selectedGameRoom = () =>
    state.floor.targetGameId ? gameRooms[state.floor.targetGameId] : undefined;
  const seats = new Map<ChipOwner, Seat>();
  for (const owner of owners) {
    const token = state.sessions[owner];
    if (token) seats.set(owner, { owner, token, send: null });
  }
  if (state.hostToken && ![...seats.values()].some((seat) => seat.token === state.hostToken)) {
    state.sessions[owners[0]] = state.hostToken;
    seats.set(owners[0], {
      owner: owners[0],
      token: state.hostToken,
      send: null,
    });
  }
  const awaitingPlayback = new Set<Seat>();
  let driver: RoundDriver | undefined;
  let cancelDeadline: CancelTimer | undefined;
  let cancelElimination: CancelTimer | undefined;
  let cancelPresentation: CancelTimer | undefined;
  let cancelBluff: CancelTimer | undefined;
  let cancelFloorTimeout: CancelTimer | undefined;
  let floorReturnPending = false;
  const livePlayers = () =>
    state.deathmatch
      ? participants(state.deathmatch)
          .filter(([, player]) => !player.eliminated)
          .map(([owner]) => owner)
      : [];
  const rouletteVariant = () => state.room?.settings.variant ?? DEFAULT_ROULETTE_VARIANT;
  const connectedOwners = () =>
    [...seats.values()].filter((seat) => seat.send).map((seat) => seat.owner);
  const npcOwners = () => owners.filter((owner) => state.npcs?.[owner]);
  const freeOwner = () => owners.find((owner) => !seats.has(owner) && !state.npcs?.[owner]);
  const snapshot = (owner: ChipOwner) =>
    roomSnapshot(state, owner, [...connectedOwners(), ...npcOwners()], now());
  const director = createNpcDirector({
    now,
    random: npcRandom,
    after: (delay, run) => driver?.after(delay, run) ?? (() => {}),
    read: () => {
      if (deleted || !driver || state.round.phase !== "open" || !state.deathmatch || !state.npcs)
        return;
      return {
        id: state.round.id,
        match: state.deathmatch,
        roster: state.npcs,
        bets: state.ledger.bets,
        variant: rouletteVariant(),
      };
    },
    plan: (input, seed, budget = 42, hasTime = () => true) => {
      const mode = state.room?.settings.mode;
      const bluff = state.bluff;
      if (mode === "bluff" && bluff?.liar === input.owner && bluff.spin) {
        if (!hasTime()) return;
        return chooseLiarPlan(input, bluff.spin.pocket, bluff.history, seed);
      }
      const choose = mode ? getServerGameModeRules(mode).chooseNpcPlan : chooseNpcPlan;
      return choose(input, seed, budget, hasTime);
    },
    place: placeNpcBets,
    confirm: (owner) => confirmMatchBet(owner),
  });

  function canMatchBet(owner: ChipOwner) {
    const match = state.deathmatch;
    const player = match?.players[owner];
    return !deleted &&
      state.round.phase === "open" &&
      match &&
      match.endsAt !== null &&
      now() < match.endsAt &&
      player &&
      !player.confirmed &&
      !player.eliminated
      ? match
      : undefined;
  }

  function placeNpcBets(owner: ChipOwner, wagers: readonly NpcWager[], replace: boolean) {
    const match = canMatchBet(owner);
    if (!state.npcs?.[owner] || !match) return false;
    let ledger = state.ledger;
    // 消すBETがある時だけ「置き直し」になる。最初のBETは数えない。
    const revising = replace && ledger.bets.some((chip) => chip.owner === owner);
    if (replace) {
      while (ledger.bets.some((chip) => chip.owner === owner)) {
        const undone = applyBetCommand(ledger, owner, { type: "undo" });
        if (undone === ledger) return false;
        ledger = undone;
      }
    }
    const variant = rouletteVariant();
    for (const { betId, amount } of wagers) {
      const funded = fundStake(ledger, owner, amount);
      if (!funded) return false;
      const placed = applyBetCommand(
        funded.ledger,
        owner,
        { type: "place", betId, values: funded.values },
        false,
        variant,
      );
      if (placed === funded.ledger) return false;
      ledger = placed;
    }
    if (!canMatchBet(owner)) return false;
    state.ledger = ledger;
    if (revising && state.bluff) state.bluff.edits[owner] = (state.bluff.edits[owner] ?? 0) + 1;
    state.deathmatch = updateStake(match, ledger, owner);
    publishState();
    return true;
  }

  function confirmMatchBet(owner: ChipOwner, sender?: Seat) {
    const match = canMatchBet(owner);
    if (!match || match.players[owner]!.stake < requiredStake(match, owner)) return false;
    state.deathmatch = updateStake(match, state.ledger, owner, true);
    if (
      !participants(state.deathmatch).every(
        ([, player]) => player.eliminated || player.confirmed,
      ) ||
      !closeMatchBetting(sender)
    )
      publishState(sender, sender && "confirmBet");
    return true;
  }

  function publishState(
    sender?: Seat,
    accepted?: Extract<RoomMessage, { type: "state" }>["accepted"],
    skip?: Seat,
  ) {
    save?.(state);
    broadcast(
      [...seats.values()].filter((entry) => entry !== skip),
      (entry) => ({
        type: "state",
        state: snapshot(entry.owner),
        accepted: entry === sender ? accepted : undefined,
      }),
    );
    director.sync();
  }

  function failFloorTransition(transitionId: number) {
    if (state.floor.phase !== "transitioning" || state.floor.transitionId !== transitionId) return;
    cancelFloorTimeout?.();
    state.floor = { ...state.floor, phase: "floor", status: "failed" };
    publishState();
  }

  function connectedMembers(): CasinoGameMember[] {
    return [...seats.values()].flatMap(({ owner, send, token }) =>
      send ? [{ owner, token }] : [],
    );
  }

  function releaseAbsentSeats(members: readonly CasinoGameMember[]) {
    for (const [owner, entry] of seats) {
      if (entry.send || members.some((member) => member.owner === owner)) continue;
      seats.delete(owner);
      delete state.sessions[owner];
    }
  }

  function closePracticeBetting(sender?: Seat) {
    const { practice } = state;
    if (
      !practice ||
      !driver ||
      !canClosePracticeBets(practice, connectedOwners(), state.round.phase, seats.size)
    )
      return false;
    state.round = { id: state.round.id, phase: "closed" };
    publishState(sender, sender && "confirmBet");
    driver.playRound(state.round.id);
    return true;
  }

  function endPractice(seat: Seat) {
    driver?.cancelRound?.();
    awaitingPlayback.clear();
    resetGameToWaiting(state, endPracticeSettings(state.room?.settings));
    publishState(seat, "endPractice");
  }

  /** 試合後の片付け。参加者・NPC・ルール設定を残して、待機状態にする。 */
  function resetFinishedMatch() {
    if (state.room?.phase !== "finished" || state.round.phase !== "finished") return false;
    driver?.cancelRound?.();
    cancelDeadline?.();
    cancelElimination?.();
    cancelPresentation?.();
    cancelBluff?.();
    awaitingPlayback.clear();
    resetGameToWaiting(state, state.room.settings);
    return true;
  }

  function returnToWaiting(seat: Seat) {
    if (!resetFinishedMatch()) return false;
    publishState(seat, "returnToWaiting");
    return true;
  }

  /** フロアに戻らず、遊んでいたゲームの待機画面(ルール設定)を開く。ホストだけが使える。 */
  function returnToSettings(seat: Seat) {
    const { floor } = state;
    if (seat.token !== state.hostToken || floor.phase !== "game" || floorReturnPending)
      return false;
    if (!resetFinishedMatch()) return false;
    state.floor = floor;
    publishState(seat, "returnToSettings");
    return true;
  }

  function leave(seat: Seat) {
    const spectator =
      state.room?.phase === "playing" &&
      state.deathmatch &&
      npcOwners().length > 0 &&
      state.deathmatch.players[seat.owner]?.eliminated &&
      participants(state.deathmatch).every(
        ([owner, player]) => state.npcs?.[owner] || player.eliminated,
      );
    const rankedResults = Boolean(
      state.deathmatch?.competition && state.room?.phase === "finished",
    );
    if (
      ((npcOwners().length || rankedResults) && seats.size === 1) ||
      (seat.token === state.hostToken && !spectator && !rankedResults)
    ) {
      deleted = true;
      director.stop();
      driver?.cancelRound?.();
      cancelDeadline?.();
      cancelElimination?.();
      cancelPresentation?.();
      cancelBluff?.();
      broadcast(seats.values(), (entry) => ({
        type: entry === seat ? "left" : "roomClosed",
      }));
      seats.clear();
      awaitingPlayback.clear();
      onDelete?.();
      return;
    }

    const { owner } = seat;
    seats.delete(owner);
    delete state.sessions[owner];
    seat.send?.({ type: "left" });
    seat.send = null;
    const wasAwaiting = awaitingPlayback.delete(seat);
    if (spectator || rankedResults) {
      if (seat.token === state.hostToken) state.hostToken = seats.values().next().value?.token;
      if (wasAwaiting && awaitingPlayback.size === 0 && advance("next")) return;
      publishState();
      return;
    }
    if (state.practice) {
      state.practice = {
        ...state.practice,
        confirmed: state.practice.confirmed.filter((confirmed) => confirmed !== owner),
      };
      if (state.round.phase === "open") {
        state.ledger = {
          ...state.ledger,
          bets: state.ledger.bets.filter((bet) => bet.owner !== owner),
        };
        if (closePracticeBetting()) return;
      }
    }
    if (state.room?.phase === "playing" && state.deathmatch) {
      const players = { ...state.deathmatch.players };
      delete players[owner];
      state.deathmatch = { ...state.deathmatch, players };
      const survivors = participants(state.deathmatch).filter(([, player]) => !player.eliminated);
      if (survivors.length <= 1 && !state.deathmatch.result) {
        driver?.cancelRound?.();
        cancelDeadline?.();
        cancelElimination?.();
        cancelPresentation?.();
        awaitingPlayback.clear();
        state.ledger = { ...state.ledger, bets: [] };
        state.settlement = null;
        const { elimination: _, ...match } = state.deathmatch;
        const winners = survivors.map(([winner]) => winner);
        state.deathmatch = {
          ...match,
          endsAt: null,
          finishedAt: now(),
          result: { kind: winners.length ? "win" : "draw", winners },
        };
        state.round = { ...state.round, phase: "finished" };
        state.room = { ...state.room, phase: "finished" };
      } else if (state.round.phase === "open") {
        state.ledger = {
          ...state.ledger,
          bets: state.ledger.bets.filter((bet) => bet.owner !== owner),
        };
        if (survivors.every(([, player]) => player.confirmed) && closeMatchBetting()) return;
      }
    }
    if (wasAwaiting && awaitingPlayback.size === 0 && advance("next")) return;
    if (state.round.phase === "bluffVoting" && state.bluff) {
      for (const vote of Object.values(state.bluff.votes)) {
        if (!vote.confirmed && vote.choice === owner) vote.choice = null;
      }
      if (livePlayers().every((player) => state.bluff?.votes[player]?.confirmed)) {
        closeBluffVoting();
        return;
      }
    }
    publishState();
  }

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
    driver?.prepareBluff?.(state.round.id);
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
      cancelBluff = driver?.after(Math.max(0, time - now()), () => expireBluff(id, phase));
  }

  function expireBluff(id: number, phase: RoomRound["phase"]) {
    const { bluff, round, deathmatch: match } = state;
    const settings = state.room?.settings;
    if (
      deleted ||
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
        if (!awaitingPlayback.size) advance("next");
        else
          cancelBluff = driver?.after(MAX_SETTLEMENT_WAIT_MS, () => {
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

  function scheduleDeadline() {
    cancelDeadline?.();
    const deadline = state.deathmatch?.endsAt;
    if (deleted || deadline == null || state.round.phase !== "open") return;
    const { id } = state.round;
    cancelDeadline = driver?.after(Math.max(0, deadline - now()), () => expireBetting(id));
  }

  function closeMatchBetting(sender?: Seat) {
    if (deleted || !state.deathmatch || state.round.phase !== "open" || !driver) return false;
    const closed = closeBetting(state.deathmatch, state.ledger, random, rouletteVariant());
    if (!closed) return false;
    state.ledger = closed.ledger;
    state.deathmatch = closed.match;
    state.round = { id: state.round.id, phase: "closed" };
    cancelDeadline?.();
    publishState(sender, sender && "confirmBet");
    driver.playRound(state.round.id);
    return true;
  }

  function expireBetting(roundId: number) {
    if (
      deleted ||
      state.round.id !== roundId ||
      state.round.phase !== "open" ||
      state.deathmatch?.endsAt == null
    )
      return;
    if (now() >= state.deathmatch.endsAt) closeMatchBetting();
    else scheduleDeadline();
  }

  function scheduleElimination() {
    cancelElimination?.();
    const event = state.deathmatch?.elimination;
    if (!event || state.round.phase !== "elimination") return;
    cancelElimination = driver?.after(Math.max(0, event.endsAt - now()), () =>
      expireElimination(event.id),
    );
  }

  function expireElimination(id: number) {
    const match = state.deathmatch;
    const event = match?.elimination;
    const settings = state.room?.settings;
    if (
      deleted ||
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
    if (deleted || state.round.phase !== "presentation" || !event) return;
    cancelPresentation = driver?.after(Math.max(0, event.endsAt - now()), () =>
      expirePresentation(event.id),
    );
  }

  function expirePresentation(id: number) {
    const match = state.deathmatch;
    const competition = match?.competition;
    const settings = state.room?.settings;
    if (
      deleted ||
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
    if (deleted) return null;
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
    rouletteVariant,
    bindRoundDriver(next: RoundDriver) {
      driver = next;
      scheduleDeadline();
      scheduleElimination();
      schedulePresentation();
      scheduleBluff();
      if (state.round.phase === "bluffPreparing") driver.prepareBluff?.(state.round.id);
      director.sync();
      return () => {
        if (driver === next) {
          director.stop();
          cancelDeadline?.();
          cancelElimination?.();
          cancelPresentation?.();
          cancelBluff?.();
          driver = undefined;
        }
      };
    },
    expireBetting,
    expireElimination,
    expirePresentation,
    expireBluff,
    bluffTransitionTime,
    bluffSpin: (id: number) => (state.round.id === id ? state.bluff?.spin : undefined),
    acceptBluffSpin(id: number, spin: PreparedSpin) {
      if (
        deleted ||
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
      if (deleted || id !== state.round.id || state.round.phase !== "bluffPreparing") return;
      state.round = { id, phase: "retry" };
      publishState();
    },
    advance: (action: "spin" | "result") => advance(action),
    beginSettlement() {
      const { bluff, round } = state;
      if (bluff) {
        if (deleted || round.phase !== "result") return false;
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
        deleted ||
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
        deleted ||
        state.round.phase !== "spinning" ||
        state.round.id !== roundId ||
        state.wheel?.finished
      )
        return;
      state.round = { id: roundId, phase: "retry" };
      publishState();
    },
    connect(send: SendRoomMessage, startRound?: (roundId: number) => void): RoomConnection {
      let seat: Seat | undefined;
      const reject = () => send({ type: "error", code: "rejected" });

      return {
        receive(raw: string) {
          if (deleted) {
            send({ type: "roomClosed" });
            return;
          }
          const command = parseRoomRequest(raw);
          if (!command || (!seat && command.type !== "join")) {
            send({ type: "error", code: "invalid" });
            return;
          }

          if (command.type === "join") {
            if (seat) return;
            const existing = [...seats.values()].find((entry) => entry.token === command.token);
            const admissionClosed =
              !!state.floor.started ||
              gameStartPending ||
              (state.floor.phase === "transitioning" &&
                selectedGameRoom()?.closeAdmissionDuringTransition);
            const free =
              !state.deathmatch && !state.practice && !existing && !admissionClosed && freeOwner();
            // 切断の知らせが届かないことがあるので、本人の合言葉なら古い接続から席を引き継ぐ。
            existing?.send?.({ type: "error", code: "replaced" });
            const unfinished = !!existing && awaitingPlayback.delete(existing);
            seat =
              existing ?? (free ? { owner: free, token: crypto.randomUUID(), send } : undefined);
            if (!seat) {
              send({ type: "error", code: "full" });
              return;
            }
            seat.send = send;
            seats.set(seat.owner, seat);
            state.sessions[seat.owner] = seat.token;
            send({
              type: "joined",
              token: seat.token,
              state: snapshot(seat.owner),
            });
            if (state.room && state.room.phase !== "playing")
              publishState(undefined, undefined, seat);
            else save?.(state);
            if (unfinished && awaitingPlayback.size === 0) advance("next");
            return;
          }

          if (!seat || seat.send !== send) return;
          if (command.type === "leave") {
            if (
              !state.room ||
              (command.roundId !== undefined && command.roundId !== state.round.id)
            )
              return reject();
            const departing = seat;
            seat = undefined;
            leave(departing);
            return;
          }
          if (command.type === "settlementDone") {
            if (
              state.round.id === command.roundId &&
              awaitingPlayback.delete(seat) &&
              awaitingPlayback.size === 0
            ) {
              advance("next");
            }
            return;
          }
          const isHost = seat.token === state.hostToken;
          if (
            command.type === "startSelectedGame" ||
            command.type === "updateSelectedGameSettings" ||
            command.type === "startGame" ||
            command.type === "rematch"
          ) {
            const floor = state.floor;
            const usesSelection = "gameId" in command;
            const gameId = usesSelection
              ? command.gameId
              : ((floor.phase === "game" ? floor.targetGameId : null) ?? DEFAULT_CASINO_GAME_ID);
            const gameRoom = gameRooms[gameId];
            if (
              !isHost ||
              command.roundId !== state.round.id ||
              !state.room ||
              state.room.phase === "playing" ||
              floor.phase === "transitioning" ||
              (usesSelection &&
                (floor.phase !== "game" ||
                  floor.targetGameId !== gameId ||
                  state.room.phase !== "waiting")) ||
              floor.started ||
              gameStartPending ||
              floorReturnPending ||
              !gameRoom
            )
              return reject();
            if (command.type === "updateSelectedGameSettings") {
              const settings = gameRoom.parseSettings?.(command.settings);
              if (!settings) return reject();
              state.floor = { ...floor, settings };
              publishState(seat, command.type);
              return;
            }
            const host = seat;
            const members = connectedMembers();
            const accepted = command.type;
            const engine = gameRoom;
            function finish(started: boolean) {
              gameStartPending = false;
              if (!started) return reject();
              if (deleted || state.floor !== floor) return engine.reset?.();
              releaseAbsentSeats(members);
              if (engine.tracksExternalMatch) state.floor = { ...floor, started: true };
              publishState(host, accepted);
              engine.afterStart?.();
            }
            function fail() {
              gameStartPending = false;
              reject();
            }
            gameStartPending = true;
            try {
              const started = gameRoom.start({
                host: host.owner,
                members,
                npcs: state.npcs,
                settings: floor.settings,
                replay: command.type === "rematch",
              });
              if (typeof started === "boolean") finish(started);
              else void started.then(finish).catch(fail);
            } catch {
              fail();
            }
            return;
          }
          if (command.type === "enterGame") {
            const game = CASINO_GAMES.find((entry) => entry.id === command.gameId);
            if (
              !isHost ||
              !game?.enterable ||
              !state.room ||
              state.room.phase !== "waiting" ||
              state.floor.phase !== "floor" ||
              state.round.phase !== "open" ||
              state.ledger.bets.length ||
              command.roundId !== state.round.id ||
              command.transitionId !== state.floor.transitionId + 1
            )
              return reject();
            if (!gameRooms[game.id]) return reject();
            const required = connectedOwners();
            state.floor = {
              phase: "transitioning",
              transitionId: command.transitionId,
              targetGameId: game.id,
              status: "loading",
              required,
              ready: [],
            };
            cancelFloorTimeout?.();
            cancelFloorTimeout = driver?.after(20_000, () =>
              failFloorTransition(command.transitionId),
            );
            publishState(seat, command.type);
            return;
          }
          if (command.type === "gameReady" || command.type === "gameFailed") {
            const floor = state.floor;
            if (
              command.roundId !== state.round.id ||
              command.transitionId !== floor.transitionId ||
              floor.phase !== "transitioning" ||
              !floor.required.includes(seat.owner)
            )
              return reject();
            if (command.type === "gameFailed") {
              cancelFloorTimeout?.();
              state.floor = { ...floor, phase: "floor", status: "failed" };
            } else {
              const ready = floor.ready.includes(seat.owner)
                ? floor.ready
                : [...floor.ready, seat.owner];
              if (ready.length === floor.required.length) cancelFloorTimeout?.();
              state.floor = {
                ...floor,
                phase: ready.length === floor.required.length ? "game" : "transitioning",
                status: ready.length === floor.required.length ? "ready" : "loading",
                ready,
              };
            }
            publishState(seat, command.type);
            return;
          }
          if (command.type === "returnToFloor") {
            const finished = state.room?.phase === "finished" && state.round.phase === "finished";
            const idleWaiting =
              state.room?.phase === "waiting" &&
              state.round.phase === "open" &&
              state.ledger.bets.length === 0;
            if (
              !isHost ||
              command.roundId !== state.round.id ||
              command.transitionId !== state.floor.transitionId ||
              state.floor.phase !== "game" ||
              (!finished && !idleWaiting) ||
              floorReturnPending ||
              gameStartPending
            )
              return reject();
            const completeReturn = () => {
              if (state.floor.phase !== "game" || state.floor.transitionId !== command.transitionId)
                return;
              floorReturnPending = false;
              resetGameToWaiting(state, DEFAULT_GAME_SETTINGS);
              state.npcs = undefined;
              cancelFloorTimeout?.();
              publishState(seat, command.type);
            };
            const gameRoom = selectedGameRoom();
            const canReturn = gameRoom?.canReturn;
            if (state.floor.started && canReturn) {
              floorReturnPending = true;
              void Promise.resolve()
                .then(canReturn)
                .then(async (allowed) => {
                  if (!allowed) return reject();
                  await gameRoom?.reset?.();
                  completeReturn();
                })
                .catch(reject)
                .finally(() => {
                  floorReturnPending = false;
                });
            } else completeReturn();
            return;
          }
          if (command.type === "endPractice") {
            if (!canEndPractice(isHost, state.practice)) return reject();
            endPractice(seat);
            return;
          }
          if (command.type === "returnToWaiting") {
            if (command.roundId !== state.round.id || !returnToWaiting(seat)) return reject();
            return;
          }
          if (command.type === "returnToSettings") {
            if (command.roundId !== state.round.id || !returnToSettings(seat)) return reject();
            return;
          }
          if (command.roundId !== state.round.id) return reject();
          if (command.type === "updateSettings") {
            if (!state.room) return reject();
            const room = confirmRoomSettings(
              state.room,
              isHost ? "host" : "participant",
              command.settings,
            );
            if (!room) return reject();
            state.room = room;
            if (room.settings.mode === "practice") state.npcs = undefined;
            publishState(seat, command.type);
            return;
          }
          if (
            command.type === "addNpc" ||
            command.type === "configureNpc" ||
            command.type === "removeNpc"
          ) {
            if (
              !isHost ||
              state.room?.phase !== "waiting" ||
              state.floor.started ||
              gameStartPending ||
              state.room.settings.mode === "practice"
            )
              return reject();
            const roster = { ...state.npcs };
            if (command.type === "addNpc") {
              const owner = freeOwner();
              const number = nextNpcNumber(roster);
              if (!owner || !number) return reject();
              roster[owner] = { number, preference: "random" };
            } else {
              const npc = roster[command.owner];
              if (!npc) return reject();
              if (command.type === "removeNpc") delete roster[command.owner];
              else
                roster[command.owner] = {
                  number: npc.number,
                  preference: command.preference,
                };
            }
            state.npcs = Object.keys(roster).length ? roster : undefined;
            publishState(seat, command.type);
            return;
          }
          if (state.room?.phase === "waiting" || state.room?.phase === "finished") return reject();

          if (command.type === "selectBluffVote" || command.type === "confirmBluffVote") {
            if (
              !changeBluffVote(
                seat,
                command.type,
                command.type === "selectBluffVote" ? command.choice : undefined,
              )
            )
              return reject();
            return;
          }
          if (command.type === "closeBluffVote") {
            if (
              !isHost ||
              !state.bluff ||
              now() - state.bluff.since < BLUFF_TIMING.hostClose ||
              !closeBluffVoting(seat, command.type)
            )
              return reject();
            return;
          }
          if (command.type === "start") {
            if (isHost && state.round.phase === "retry" && state.bluff && !state.bluff.spin) {
              state.round = { id: state.round.id, phase: "bluffPreparing" };
              driver?.prepareBluff?.(state.round.id);
              publishState(seat, command.type);
              return;
            }
            const managed = state.deathmatch || state.practice;
            if (managed && (!isHost || state.round.phase !== "retry")) return reject();
            const play = managed ? driver?.playRound : startRound;
            if (!play || !advance("close", seat)) return reject();
            play(state.round.id);
            return;
          }
          if (state.round.phase !== "open") return reject();
          if (state.deathmatch) {
            if (state.deathmatch.endsAt !== null && now() >= state.deathmatch.endsAt) {
              expireBetting(state.round.id);
              return reject();
            }
            if (!canMatchBet(seat.owner)) return reject();
            if (command.type === "confirmBet") {
              if (!confirmMatchBet(seat.owner, seat)) return reject();
              return;
            }
          }
          if (state.practice) {
            if (state.practice.confirmed.includes(seat.owner)) return reject();
            if (command.type === "confirmBet") {
              const practice = confirmPracticeBet(state.practice, seat.owner);
              if (!practice) return reject();
              state.practice = practice;
              if (!closePracticeBetting(seat)) publishState(seat, command.type);
              return;
            }
          }
          const chipLimit = state.practice ? PRACTICE_CHIP_LIMIT : MATCH_CHIP_LIMIT;
          if (
            command.type === "place" &&
            state.ledger.bets.filter((chip) => chip.owner === seat!.owner).length +
              command.values.length >
              chipLimit
          ) {
            send({ type: "error", code: "chip_limit" });
            return;
          }
          let next = state.ledger;
          if (command.type === "exchange" && state.deathmatch) {
            next = exchangeChips(next, seat.owner, command.from, command.to, command.count);
          } else if (command.type === "place" || command.type === "undo") {
            next = applyBetCommand(
              next,
              seat.owner,
              command.type === "place" ? command : { type: "undo" },
              Boolean(state.practice),
              rouletteVariant(),
            );
          }
          if (next === state.ledger) return reject();

          state.ledger = next;
          if (state.bluff && command.type === "undo")
            state.bluff.edits[seat.owner] = (state.bluff.edits[seat.owner] ?? 0) + 1;
          if (state.deathmatch) state.deathmatch = updateStake(state.deathmatch, next, seat.owner);
          publishState(seat, command.type);
        },
        disconnect() {
          // 引き継がれた古い接続が切れても、席は新しい接続のもの。
          if (!seat || deleted || seat.send !== send) return;
          const { owner } = seat;
          seat.send = null;
          if (state.floor.phase === "transitioning" && state.floor.required.includes(owner)) {
            failFloorTransition(state.floor.transitionId);
          }
          if (awaitingPlayback.delete(seat) && awaitingPlayback.size === 0) advance("next");
          // 練習は期限がないので、残りの全員が確定済みならここで締め切る。
          closePracticeBetting();
          if (
            !state.deathmatch &&
            !state.practice &&
            !state.floor.started &&
            !gameStartPending &&
            seat.token !== state.hostToken &&
            (state.room?.phase === "waiting" || canReleaseSeat(state.ledger, owner))
          ) {
            seats.delete(owner);
            delete state.sessions[owner];
            if (!state.room) save?.(state);
          }
          if (state.room && state.room.phase !== "playing") publishState();
          seat = undefined;
        },
      };
    },
  };
}
