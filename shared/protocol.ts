import type { SettlementPlan } from '../src/game/state/roulette-settlement.ts';
import type { WheelPhysicsState } from '../src/game/wheel/wheel-physics.ts';
import type { PlacedBetChip } from '../src/game/state/board-bets.ts';
import type { ChipDenomination, ChipOwner } from '../src/game/state/chip-model.ts';
import type { ChipCounts } from '../src/game/state/player-chip-wallet.ts';

export const ROOM_ID = 'roulette';
export const ROOM_SOCKET_PATH = `/api/rooms/${ROOM_ID}/ws`;

export type RoomCommand =
  | { type: 'place'; betId: string; values: readonly ChipDenomination[] }
  | { type: 'undo' | 'start' };

export type RoomRequest = (RoomCommand & { roundId: number }) | { type: 'join'; token?: string }
  | { type: 'settlementDone'; roundId: number };

export type RoomRound =
  | { id: number; phase: 'open' | 'closed' | 'spinning' | 'retry' }
  | { id: number; phase: 'result' | 'settling'; number: number };

export type RoomSnapshot = {
  round: RoomRound;
  wheel: WheelPhysicsState | null;
  settlement: SettlementPlan | null;
  bets: readonly PlacedBetChip[];
  owner: ChipOwner;
  held: ChipCounts;
};

export type RoomMessage =
  | { type: 'wheel'; roundId: number; frame: WheelPhysicsState }
  | { type: 'joined'; token: string; state: RoomSnapshot }
  | { type: 'state'; state: RoomSnapshot; accepted?: RoomCommand['type'] }
  | { type: 'error'; code: 'invalid' | 'rejected' | 'full' };
