import type { GameSettings } from './game-modes/settings.ts';

import type { ChipOwner } from '../src/game/state/chip-model.ts';

export type RoomRole = 'host' | 'participant';

export type PublicRoomSettings = {
  readonly phase: 'waiting' | 'playing' | 'finished';
  readonly settings: GameSettings;
};

export type DeathmatchPlayer = {
  readonly confirmed: boolean;
  readonly eliminated: boolean;
  readonly assets: number;
  readonly totalBet: number;
  readonly stake: number;
  readonly autoBet: number;
};

export type DeathmatchResult = {
  readonly kind: 'win' | 'draw';
  readonly winners: readonly ChipOwner[];
};

export type DeathmatchState = {
  readonly roundNumber: number;
  readonly minimumBet: number;
  readonly nextMinimumBet: number;
  readonly endsAt: number | null;
  readonly players: Readonly<Partial<Record<ChipOwner, DeathmatchPlayer>>>;
  readonly result: DeathmatchResult | null;
};
