import type { GameSettings } from './game-modes/settings.ts';

export type RoomRole = 'host' | 'participant';

export type PublicRoomSettings = {
  readonly phase: 'waiting' | 'playing';
  readonly settings: GameSettings;
};
