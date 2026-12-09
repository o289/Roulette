import type { PlacedBetChip } from '../src/game/state/board-bets.ts';
import type { ChipDenomination, ChipOwner } from '../src/game/state/chip-model.ts';
import type { ChipCounts } from '../src/game/state/player-chip-wallet.ts';

export const ROOM_ID = 'roulette';
export const ROOM_SOCKET_PATH = `/api/rooms/${ROOM_ID}/ws`;

export type RoomCommand =
  | { type: 'place'; betId: string; values: readonly ChipDenomination[] }
  | { type: 'undo' };

export type RoomRequest = RoomCommand | { type: 'join'; token?: string };

export type RoomSnapshot = {
  bets: readonly PlacedBetChip[];
  owner: ChipOwner;
  held: ChipCounts;
};

export type RoomMessage =
  | { type: 'joined'; token: string; state: RoomSnapshot }
  | { type: 'state'; state: RoomSnapshot; accepted?: RoomCommand['type'] }
  | { type: 'error'; code: 'invalid' | 'rejected' | 'full' };
