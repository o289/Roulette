import type { WheelPhysicsState } from '../../../src/game/wheel/wheel-physics.ts';
import type { RoomCommand } from '../../../shared/protocol.ts';
import { CHIP_OWNERS, type ChipOwner } from '../../../src/game/state/chip-model.ts';
import type { RoomConnection, SendRoomMessage } from '../ports/connection.ts';
import { broadcast } from '../websocket/broadcast.ts';
import { parseRoomRequest } from '../websocket/handle-message.ts';
import { applyBetCommand, canReleaseSeat, prepareSettlement, settleBets } from './bets.ts';
import { createRoomState, roomSnapshot, type RoomState } from './room-state.ts';
import { advanceRound, type RoundAction } from './round.ts';

type Seat = { owner: ChipOwner; token: string; send: SendRoomMessage | null };
const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

export function createRoom(state: RoomState = createRoomState(), save?: (state: RoomState) => void) {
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

  function publishState(sender?: Seat, accepted?: RoomCommand['type']) {
    save?.(state);
    broadcast(seats.values(), (entry) => ({
      type: 'state', state: roomSnapshot(state, entry.owner), accepted: entry === sender ? accepted : undefined,
    }));
  }

  function advance(action: RoundAction, sender?: Seat) {
    const next = advanceRound(state.round, action, state.wheel?.result ?? null);
    if (!next) return null;
    if (action === 'settle' && next.phase === 'settling') {
      state.settlement = prepareSettlement(state.ledger, next.number);
      if (state.ledger.bets.length) for (const seat of seats.values()) {
        if (seat.send) awaitingPlayback.add(seat);
      }
    }
    if (action === 'next' && state.settlement) {
      state.ledger = settleBets(state.ledger, state.settlement);
      state.settlement = null;
      awaitingPlayback.clear();
    }
    if (action === 'spin') state.wheel = null;
    state.round = next;
    publishState(sender, sender ? 'start' : undefined);
    return next;
  }

  return {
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
      return {
        receive(raw: string) {
          const command = parseRoomRequest(raw);
          if (!command || (!seat && command.type !== 'join')) {
            send({ type: 'error', code: 'invalid' });
            return;
          }

          if (command.type === 'join') {
            if (seat) return;
            const resumed = [...seats.values()].find((entry) => entry.token === command.token && !entry.send);
            const free = owners.find((owner) => !seats.has(owner));
            seat = resumed ?? (free ? { owner: free, token: crypto.randomUUID(), send } : undefined);
            if (!seat) {
              send({ type: 'error', code: 'full' });
              return;
            }
            seat.send = send;
            seats.set(seat.owner, seat);
            if (state.sessions[seat.owner] !== seat.token) {
              state.sessions[seat.owner] = seat.token;
              save?.(state);
            }
            send({ type: 'joined', token: seat.token, state: roomSnapshot(state, seat.owner) });
            return;
          }

          if (!seat) return;
          if (command.type === 'settlementDone') {
            if (state.round.id === command.roundId && awaitingPlayback.delete(seat) && awaitingPlayback.size === 0) {
              advance('next');
            }
            return;
          }
          if (state.room?.phase === 'waiting') {
            send({ type: 'error', code: 'rejected' });
            return;
          }
          if (command.type === 'start') {
            if (!startRound || command.roundId !== state.round.id || !advance('close', seat)) {
              send({ type: 'error', code: 'rejected' });
              return;
            }
            startRound(state.round.id);
            return;
          }
          if (state.round.phase !== 'open' || command.roundId !== state.round.id) {
            send({ type: 'error', code: 'rejected' });
            return;
          }
          const next = applyBetCommand(state.ledger, seat.owner, command.type === 'place' ? command : { type: 'undo' });
          if (next === state.ledger) {
            send({ type: 'error', code: 'rejected' });
            return;
          }

          state.ledger = next;
          publishState(seat, command.type);
        },
        disconnect() {
          if (!seat) return;
          const { owner } = seat;
          seat.send = null;
          if (awaitingPlayback.delete(seat) && awaitingPlayback.size === 0) advance('next');
          // Retain the session while chips are wagered or the wallet differs from its opening balance.
          if (seat.token !== state.hostToken && canReleaseSeat(state.ledger, owner)) {
            seats.delete(owner);
            delete state.sessions[owner];
            save?.(state);
          }
          seat = undefined;
        },
      };
    },
  };
}
