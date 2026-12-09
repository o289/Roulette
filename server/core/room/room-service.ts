import type { WheelPhysicsState } from '../../../src/game/wheel/wheel-physics.ts';
import type { RoomCommand, RoomMessage, RoomRound, RoomSnapshot } from '../../../shared/protocol.ts';
import { CHIP_DENOMINATIONS, CHIP_OWNERS, type ChipOwner } from '../../../src/game/state/chip-model.ts';
import { createPlayerRound, placePlayerBet, updatePlayerRound } from '../../../src/game/state/player-chip-wallet.ts';
import { planSettlement, type SettlementPlan } from '../../../src/game/state/roulette-settlement.ts';
import { advanceRound, type RoundAction } from './round.ts';
import { parseRoomRequest } from '../websocket/handle-message.ts';

type Send = (message: RoomMessage) => void;
type Seat = { owner: ChipOwner; token: string; send: Send | null };
const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

export function createRoom() {
  const seats = new Map<ChipOwner, Seat>();
  let ledger = createPlayerRound();
  const openingWallets = ledger.wallets;
  let round: RoomRound = { id: 1, phase: 'open' };
  let wheel: WheelPhysicsState | null = null;
  let settlement: SettlementPlan | null = null;
  const awaitingPlayback = new Set<Seat>();
  const snapshot = (owner: ChipOwner): RoomSnapshot => ({
    round, wheel, settlement, bets: ledger.bets, owner, held: ledger.wallets[owner].held,
  });

  function broadcast(sender?: Seat, accepted?: RoomCommand['type']) {
    for (const entry of seats.values()) {
      entry.send?.({ type: 'state', state: snapshot(entry.owner), accepted: entry === sender ? accepted : undefined });
    }
  }

  function advance(action: RoundAction, sender?: Seat) {
    const next = advanceRound(round, action, wheel?.result ?? null);
    if (!next) return null;
    if (action === 'settle' && next.phase === 'settling') {
      settlement = planSettlement(ledger.bets, next.number);
      if (ledger.bets.length) for (const seat of seats.values()) {
        if (seat.send) awaitingPlayback.add(seat);
      }
    }
    if (action === 'next' && settlement) {
      ledger = updatePlayerRound(ledger, { type: 'settle', bets: ledger.bets, winning: settlement.winning });
      settlement = null;
      awaitingPlayback.clear();
    }
    if (action === 'spin') wheel = null;
    round = next;
    broadcast(sender, sender ? 'start' : undefined);
    return round;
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
      if (round.id === roundId) advance('next');
    },
    publishWheel(roundId: number, frame: WheelPhysicsState) {
      if (round.phase !== 'spinning' || round.id !== roundId || wheel?.finished) return;
      wheel = frame;
      for (const seat of seats.values()) seat.send?.({ type: 'wheel', roundId, frame });
    },
    failSpin(roundId: number) {
      if (round.phase !== 'spinning' || round.id !== roundId || wheel?.finished) return;
      round = { id: round.id, phase: 'retry' };
      broadcast();
    },
    connect(send: Send, startRound?: (roundId: number) => void) {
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
            send({ type: 'joined', token: seat.token, state: snapshot(seat.owner) });
            return;
          }

          if (!seat) return;
          if (command.type === 'settlementDone') {
            if (round.id === command.roundId && awaitingPlayback.delete(seat) && awaitingPlayback.size === 0) {
              advance('next');
            }
            return;
          }
          if (command.type === 'start') {
            if (!startRound || command.roundId !== round.id || !advance('close', seat)) {
              send({ type: 'error', code: 'rejected' });
              return;
            }
            startRound(round.id);
            return;
          }
          if (round.phase !== 'open' || command.roundId !== round.id) {
            send({ type: 'error', code: 'rejected' });
            return;
          }
          const { owner } = seat;
          const next = command.type === 'place'
            ? placePlayerBet(ledger, { ...command, owner, batchId: crypto.randomUUID() })
            : updatePlayerRound(ledger, { type: 'undo', owner });
          if (next === ledger) {
            send({ type: 'error', code: 'rejected' });
            return;
          }

          ledger = next;
          broadcast(seat, command.type);
        },
        disconnect() {
          if (!seat) return;
          const { owner } = seat;
          seat.send = null;
          if (awaitingPlayback.delete(seat) && awaitingPlayback.size === 0) advance('next');
          // Retain the session while chips are wagered or the wallet differs from its opening balance.
          if (!ledger.bets.some((chip) => chip.owner === owner)
            && CHIP_DENOMINATIONS.every((value) => ledger.wallets[owner].held[value] === openingWallets[owner].held[value])) {
            seats.delete(owner);
          }
          seat = undefined;
        },
      };
    },
  };
}
