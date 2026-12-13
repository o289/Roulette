import type { NpcRoster } from './game-modes/npc.ts';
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

export type EliminationEvent = {
  readonly id: number;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly eliminated: readonly ChipOwner[];
  readonly survivors: number;
};

export type AssetPoint = { readonly round: number; readonly assets: number };

export type DeathmatchStatistics = {
  readonly maxPayout: number;
  readonly partial?: true;
  readonly series: Readonly<Partial<Record<ChipOwner, readonly AssetPoint[]>>>;
};

export type DeathmatchState = {
  npcs?: NpcRoster;
  readonly roundNumber: number;
  readonly minimumBet: number;
  readonly nextMinimumBet: number;
  readonly endsAt: number | null;
  readonly players: Readonly<Partial<Record<ChipOwner, DeathmatchPlayer>>>;
  readonly result: DeathmatchResult | null;
  readonly elimination?: EliminationEvent;
  readonly finishedAt?: number;
};
