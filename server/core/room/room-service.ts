import { DEFAULT_ROULETTE_VARIANT, pocketOrder } from '../../../shared/roulette.ts';
import type { WheelPhysicsState } from '../../../src/game/wheel/wheel-physics.ts';
import { ELIMINATION_MS, SHOWDOWN_MS } from '../../../shared/round-timing.ts';
import { DEFAULT_GAME_SETTINGS, readGameSettings } from '../../../shared/game-modes/settings.ts';
import type { RoomMessage } from '../../../shared/protocol.ts';
import { CHIP_OWNERS, type ChipOwner } from '../../../src/game/state/chip-model.ts';
import { startStatistics, recordSettlement } from '../game-modes/deathmatch/statistics.ts';
import { closeBetting, exchangeChips, finishRound, participants, startMatch, updateStake } from '../game-modes/deathmatch/rules.ts';
import type { RoomConnection, SendRoomMessage } from '../ports/connection.ts';
import type { CancelTimer, Scheduler } from '../ports/scheduler.ts';
import { broadcast } from '../websocket/broadcast.ts';
import { parseRoomRequest } from '../websocket/handle-message.ts';
import { applyBetCommand, canReleaseSeat, prepareSettlement, settleBets } from './bets.ts';
import { createRoomState, roomSnapshot, type RoomState } from './room-state.ts';
import { confirmRoomSettings } from './room-settings.ts';
import { createPlayerRound, EMPTY_CHIP_COUNTS } from '../../../src/game/state/player-chip-wallet.ts';
import { advanceRound, type RoundAction } from './round.ts';

type Seat = { owner: ChipOwner; token: string; send: SendRoomMessage | null };
const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];
type RoundDriver = { after: Scheduler['after']; playRound(roundId: number): void; cancelRound?(): void };

export function createRoom(state: RoomState = createRoomState(), save?: (state: RoomState) => void,
  { now = Date.now, random = Math.random, onDelete }: { now?: () => number; random?: () => number; onDelete?: () => void } = {}) {
  let deleted = false;
  const seats = new Map<ChipOwner, Seat>();
  for (const owner of owners) {
    const token = state.sessions[owner];
    if (token) seats.set(owner, { owner, token, send: null });
  }
  if (state.hostToken && !seats.has(owners[0])) {
    state.sessions[owners[0]] = state.hostToken;
    seats.set(owners[0], { owner: owners[0], token: state.hostToken, send: null });
  }
  const awaitingPlayback = new Set<Seat>();
  let driver: RoundDriver | undefined;
  let cancelDeadline: CancelTimer | undefined;
  let cancelElimination: CancelTimer | undefined;
  const rouletteVariant = () => state.room?.settings.variant ?? DEFAULT_ROULETTE_VARIANT;
  const connectedOwners = () => [...seats.values()].filter((seat) => seat.send).map((seat) => seat.owner);
  const snapshot = (owner: ChipOwner) => roomSnapshot(state, owner, connectedOwners());

  function publishState(sender?: Seat, accepted?: Extract<RoomMessage, { type: 'state' }>['accepted'], skip?: Seat) {
    save?.(state);
    broadcast([...seats.values()].filter((entry) => entry !== skip), (entry) => ({
      type: 'state', state: snapshot(entry.owner), accepted: entry === sender ? accepted : undefined,
    }));
  }

  function closePracticeBetting(sender?: Seat) {
    const { practice } = state;
    if (!practice || !driver || state.round.phase !== 'open' || seats.size < 2
      || ![...seats.keys()].every((owner) => practice.confirmed.includes(owner))) return false;
    state.round = { id: state.round.id, phase: 'closed' };
    publishState(sender, sender && 'confirmBet');
    driver.playRound(state.round.id);
    return true;
  }

  function endPractice(seat: Seat) {
    driver?.cancelRound?.();
    awaitingPlayback.clear();
    state.practice = undefined;
    state.settlement = null;
    state.wheel = null;
    state.ledger = createPlayerRound(() => EMPTY_CHIP_COUNTS);
    state.round = { id: state.round.id + 1, phase: 'open' };
    const variant = state.room?.settings.variant;
    state.room = { phase: 'waiting', settings: { ...DEFAULT_GAME_SETTINGS, ...(variant && { variant }) } };
    publishState(seat, 'endPractice');
  }

  function leave(seat: Seat) {
    if (seat.token === state.hostToken) {
      deleted = true;
      cancelDeadline?.();
      cancelElimination?.();
      broadcast(seats.values(), (entry) => ({ type: entry === seat ? 'left' : 'roomClosed' }));
      seats.clear();
      awaitingPlayback.clear();
      onDelete?.();
      return;
    }

    const { owner } = seat;
    seats.delete(owner);
    delete state.sessions[owner];
    seat.send?.({ type: 'left' });
    seat.send = null;
    const wasAwaiting = awaitingPlayback.delete(seat);
    if (state.practice) {
      state.practice = { ...state.practice, confirmed: state.practice.confirmed.filter((confirmed) => confirmed !== owner) };
      if (state.round.phase === 'open') {
        state.ledger = { ...state.ledger, bets: state.ledger.bets.filter((bet) => bet.owner !== owner) };
        if (closePracticeBetting()) return;
      }
    }
    if (state.room?.phase === 'playing' && state.deathmatch) {
      const players = { ...state.deathmatch.players };
      delete players[owner];
      state.deathmatch = { ...state.deathmatch, players };
      const survivors = participants(state.deathmatch).filter(([, player]) => !player.eliminated);
      if (survivors.length <= 1 && !state.deathmatch.result) {
        driver?.cancelRound?.();
        cancelDeadline?.();
        cancelElimination?.();
        awaitingPlayback.clear();
        state.ledger = { ...state.ledger, bets: [] };
        state.settlement = null;
        const { elimination: _, ...match } = state.deathmatch;
        const winners = survivors.map(([winner]) => winner);
        state.deathmatch = { ...match, endsAt: null, finishedAt: now(),
          result: { kind: winners.length ? 'win' : 'draw', winners } };
        state.round = { ...state.round, phase: 'finished' };
        state.room = { ...state.room, phase: 'finished' };
      } else if (state.round.phase === 'open') {
        state.ledger = { ...state.ledger, bets: state.ledger.bets.filter((bet) => bet.owner !== owner) };
        if (survivors.every(([, player]) => player.confirmed) && closeMatchBetting()) return;
      }
    }
    if (wasAwaiting && awaitingPlayback.size === 0 && advance('next')) return;
    publishState();
  }

  function scheduleDeadline() {
    cancelDeadline?.();
    const deadline = state.deathmatch?.endsAt;
    if (deadline == null || state.round.phase !== 'open') return;
    const { id } = state.round;
    cancelDeadline = driver?.after(Math.max(0, deadline - now()), () => expireBetting(id));
  }

  function closeMatchBetting(sender?: Seat) {
    if (!state.deathmatch || state.round.phase !== 'open' || !driver) return false;
    const closed = closeBetting(state.deathmatch, state.ledger, random, rouletteVariant());
    if (!closed) return false;
    state.ledger = closed.ledger;
    state.deathmatch = closed.match;
    state.round = { id: state.round.id, phase: 'closed' };
    cancelDeadline?.();
    publishState(sender, sender && 'confirmBet');
    driver.playRound(state.round.id);
    return true;
  }

  function expireBetting(roundId: number) {
    if (state.round.id !== roundId || state.round.phase !== 'open' || state.deathmatch?.endsAt == null) return;
    if (now() >= state.deathmatch.endsAt) closeMatchBetting();
    else scheduleDeadline();
  }

  function scheduleElimination() {
    cancelElimination?.();
    const event = state.deathmatch?.elimination;
    if (!event || state.round.phase !== 'elimination') return;
    cancelElimination = driver?.after(Math.max(0, event.endsAt - now()), () => expireElimination(event.id));
  }

  function expireElimination(id: number) {
    const match = state.deathmatch;
    const event = match?.elimination;
    if (!match || !event || event.id !== id || state.room?.settings.mode !== 'deathmatch' || state.round.phase !== 'elimination') return;
    if (now() < event.endsAt) { scheduleElimination(); return; }

    const { elimination: _, ...completed } = match;
    if (match.result) {
      state.round = { ...state.round, phase: 'finished' };
      state.room = { ...state.room, phase: 'finished' };
      state.deathmatch = { ...completed, finishedAt: now() };
    } else {
      state.round = { id: id + 1, phase: 'open' };
      state.deathmatch = { ...completed, endsAt: now() + state.room.settings.values.betDurationSeconds * 1000 };
      scheduleDeadline();
    }
    publishState();
  }

  function advance(action: RoundAction, sender?: Seat) {
    const previous = state.round;
    let next = advanceRound(previous, action, state.wheel?.result ?? null);
    if (!next) return null;
    if (action === 'settle' && next.phase === 'settling') {
      state.settlement = prepareSettlement(state.ledger, next.number, rouletteVariant());
      for (const seat of seats.values()) {
        if (seat.send) awaitingPlayback.add(seat);
      }
    }
    if (action === 'next' && state.settlement) {
      const settlement = state.settlement;
      if (state.practice) {
        state.ledger = createPlayerRound();
        state.practice = { confirmed: [], roundNumber: state.practice.roundNumber + 1 };
      } else {
        state.ledger = settleBets(state.ledger, settlement);
      }
      state.settlement = null;
      awaitingPlayback.clear();
      if (state.deathmatch && state.room?.settings.mode === 'deathmatch' && previous.phase === 'settling') {
        const before = state.deathmatch;
        const startsAt = now();
        const after = finishRound(before, state.ledger, state.room.settings.values, startsAt);
        const roster = participants(after);
        const eliminated = roster.filter(([owner, player]) => player.eliminated && !before.players[owner]?.eliminated)
          .map(([owner]) => owner);
        state.deathmatch = after;
        state.statistics = recordSettlement(state.statistics, before, after, settlement, state.room.settings.values.initialFunds);
        if (eliminated.length) {
          const survivors = roster.length - roster.filter(([, player]) => player.eliminated).length;
          const endsAt = startsAt + ELIMINATION_MS + (survivors === 0 ? SHOWDOWN_MS : 0);
          state.deathmatch = { ...after, endsAt: null, elimination: { id: previous.id, startsAt, endsAt, eliminated, survivors } };
          next = { ...previous, phase: 'elimination' };
        }
      }
    }
    if (action === 'spin') state.wheel = null;
    state.round = next;
    if (action === 'next') { scheduleDeadline(); scheduleElimination(); }
    publishState(sender, sender ? 'start' : undefined);
    return next;
  }

  return {
    rouletteVariant,
    bindRoundDriver(next: RoundDriver) {
      driver = next;
      scheduleDeadline();
      scheduleElimination();
      return () => {
        if (driver === next) { cancelDeadline?.(); cancelElimination?.(); driver = undefined; }
      };
    },
    expireBetting,
    expireElimination,
    advance: (action: 'spin' | 'result') => advance(action),
    beginSettlement() {
      const active = advance('settle');
      if (!active) return false;
      if (awaitingPlayback.size === 0) { advance('next'); return false; }
      return true;
    },
    expireSettlement(roundId: number) {
      if (state.round.id === roundId) advance('next');
    },
    publishWheel(roundId: number, frame: WheelPhysicsState) {
      if (state.round.phase !== 'spinning' || state.round.id !== roundId || state.wheel?.finished) return;
      if (frame.finished && (frame.result === null || !pocketOrder(rouletteVariant()).includes(frame.result))) {
        throw new RangeError('Invalid winning pocket for the table');
      }
      state.wheel = frame;
      broadcast(seats.values(), () => ({ type: 'wheel', roundId, frame }));
    },
    failSpin(roundId: number) {
      if (state.round.phase !== 'spinning' || state.round.id !== roundId || state.wheel?.finished) return;
      state.round = { id: roundId, phase: 'retry' };
      publishState();
    },
    connect(send: SendRoomMessage, startRound?: (roundId: number) => void): RoomConnection {
      let seat: Seat | undefined;
      const reject = () => send({ type: 'error', code: 'rejected' });

      return {
        receive(raw: string) {
          if (deleted) { send({ type: 'roomClosed' }); return; }
          const command = parseRoomRequest(raw);
          if (!command || (!seat && command.type !== 'join')) {
            send({ type: 'error', code: 'invalid' });
            return;
          }

          if (command.type === 'join') {
            if (seat) return;
            const existing = [...seats.values()].find((entry) => entry.token === command.token);
            const free = !state.deathmatch && !state.practice && !existing && owners.find((owner) => !seats.has(owner));
            const resumed = existing && !existing.send ? existing : undefined;
            seat = resumed ?? (free ? { owner: free, token: crypto.randomUUID(), send } : undefined);
            if (!seat) {
              send({ type: 'error', code: 'full' });
              return;
            }
            seat.send = send;
            seats.set(seat.owner, seat);
            state.sessions[seat.owner] = seat.token;
            send({ type: 'joined', token: seat.token, state: snapshot(seat.owner) });
            if (state.room && state.room.phase !== 'playing') publishState(undefined, undefined, seat);
            else save?.(state);
            return;
          }

          if (!seat) return;
          if (command.type === 'leave') {
            if (!state.room) return reject();
            const departing = seat;
            seat = undefined;
            leave(departing);
            return;
          }
          if (command.type === 'settlementDone') {
            if (state.round.id === command.roundId && awaitingPlayback.delete(seat) && awaitingPlayback.size === 0) {
              advance('next');
            }
            return;
          }
          const isHost = seat.token === state.hostToken;
          if (command.type === 'endPractice') {
            if (!isHost || !state.practice) return reject();
            endPractice(seat);
            return;
          }
          if (command.roundId !== state.round.id) return reject();
          if (command.type === 'updateSettings') {
            if (!state.room) return reject();
            const room = confirmRoomSettings(state.room, isHost ? 'host' : 'participant', command.settings);
            if (!room) return reject();
            state.room = room;
            publishState(seat, command.type);
            return;
          }
          if (command.type === 'startGame') {
            if (!driver || !isHost || !state.room || state.room.phase === 'playing') return reject();
            const players = connectedOwners();
            if (players.length < 2 || !players.includes(seat.owner)) return reject();
            const settings = readGameSettings(state.room.settings);
            if (!settings) return reject();
            for (const [owner, entry] of seats) {
              if (entry.send) continue;
              seats.delete(owner);
              delete state.sessions[owner];
            }
            state.room = { phase: 'playing', settings };
            if (settings.mode === 'practice') {
              state.ledger = createPlayerRound();
              state.practice = { confirmed: [], roundNumber: 1 };
              state.deathmatch = undefined;
              state.statistics = undefined;
            } else {
              const { ledger, match } = startMatch(settings.values, players, now());
              state.ledger = ledger;
              state.practice = undefined;
              state.deathmatch = match;
              state.statistics = startStatistics(match, settings.values.initialFunds);
            }
            state.round = { id: state.round.id + 1, phase: 'open' };
            state.wheel = null;
            publishState(seat, 'startGame');
            scheduleDeadline();
            return;
          }
          if (state.room?.phase === 'waiting' || state.room?.phase === 'finished') return reject();

          if (command.type === 'start') {
            const managed = state.deathmatch || state.practice;
            if (managed && (!isHost || state.round.phase !== 'retry')) return reject();
            const play = managed ? driver?.playRound : startRound;
            if (!play || !advance('close', seat)) return reject();
            play(state.round.id);
            return;
          }
          if (state.round.phase !== 'open') return reject();
          if (state.deathmatch) {
            if (state.deathmatch.endsAt !== null && now() >= state.deathmatch.endsAt) {
              expireBetting(state.round.id);
              return reject();
            }
            const player = state.deathmatch.players[seat.owner];
            if (!player || player.confirmed || player.eliminated) return reject();
            if (command.type === 'confirmBet') {
              if (player.stake < state.deathmatch.minimumBet) return reject();
              state.deathmatch = updateStake(state.deathmatch, state.ledger, seat.owner, true);
              if (!participants(state.deathmatch).every(([, entry]) => entry.eliminated || entry.confirmed)
                || !closeMatchBetting(seat)) publishState(seat, command.type);
              return;
            }
          }
          if (state.practice) {
            if (state.practice.confirmed.includes(seat.owner)) return reject();
            if (command.type === 'confirmBet') {
              state.practice = { ...state.practice, confirmed: [...state.practice.confirmed, seat.owner] };
              if (!closePracticeBetting(seat)) publishState(seat, command.type);
              return;
            }
          }
          let next = state.ledger;
          if (command.type === 'exchange' && state.deathmatch) {
            next = exchangeChips(next, seat.owner, command.from, command.to, command.count);
          } else if (command.type === 'place' || command.type === 'undo') {
            next = applyBetCommand(next, seat.owner, command.type === 'place' ? command : { type: 'undo' }, Boolean(state.practice), rouletteVariant());
          }
          if (next === state.ledger) return reject();

          state.ledger = next;
          if (state.deathmatch) state.deathmatch = updateStake(state.deathmatch, next, seat.owner);
          publishState(seat, command.type);
        },
        disconnect() {
          if (!seat || deleted) return;
          const { owner } = seat;
          seat.send = null;
          if (awaitingPlayback.delete(seat) && awaitingPlayback.size === 0) advance('next');
          if (!state.deathmatch && !state.practice && seat.token !== state.hostToken && (state.room?.phase === 'waiting' || canReleaseSeat(state.ledger, owner))) {
            seats.delete(owner);
            delete state.sessions[owner];
            if (!state.room) save?.(state);
          }
          if (state.room && state.room.phase !== 'playing') publishState();
          seat = undefined;
        },
      };
    },
  };
}
