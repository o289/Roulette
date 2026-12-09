import type { RoomMessage, RoomSnapshot } from '../../../shared/protocol.ts';
import { CHIP_OWNERS, type ChipOwner } from '../../../src/game/state/chip-model.ts';
import { createPlayerRound, placePlayerBet, updatePlayerRound } from '../../../src/game/state/player-chip-wallet.ts';
import { parseRoomRequest } from '../websocket/handle-message.ts';

type Send = (message: RoomMessage) => void;
type Seat = { owner: ChipOwner; token: string; send: Send | null };
const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

export function createRoom() {
  const seats = new Map<ChipOwner, Seat>();
  let round = createPlayerRound();
  const snapshot = (owner: ChipOwner): RoomSnapshot => ({
    bets: round.bets, owner, held: round.wallets[owner].held,
  });

  return {
    connect(send: Send) {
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
          const { owner } = seat;
          const next = command.type === 'place'
            ? placePlayerBet(round, { ...command, owner, batchId: crypto.randomUUID() })
            : updatePlayerRound(round, { type: 'undo', owner });
          if (next === round) {
            send({ type: 'error', code: 'rejected' });
            return;
          }

          round = next;
          for (const entry of seats.values()) {
            entry.send?.({
              type: 'state', state: snapshot(entry.owner),
              accepted: entry === seat ? command.type : undefined,
            });
          }
        },
        disconnect() {
          if (!seat) return;
          const { owner } = seat;
          seat.send = null;
          if (!round.bets.some((chip) => chip.owner === owner)) seats.delete(owner);
          seat = undefined;
        },
      };
    },
  };
}
