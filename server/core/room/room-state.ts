import type { DeathmatchState, DeathmatchStatistics, PublicRoomSettings } from '../../../shared/public-room-state.ts';
import { DEFAULT_GAME_SETTINGS } from '../../../shared/game-modes/settings.ts';
import type { NpcRoster } from '../../../shared/game-modes/npc.ts';
import type { RoomRound, RoomSnapshot } from '../../../shared/protocol.ts';
import type { ChipOwner } from '../../../src/game/state/chip-model.ts';
import { createPlayerRound, EMPTY_CHIP_COUNTS } from '../../../src/game/state/player-chip-wallet.ts';
import type { SettlementPlan } from '../../../src/game/state/roulette-settlement.ts';
import type { WheelPhysicsState } from '../../../src/game/wheel/wheel-physics.ts';
import { publicBluff, type BluffRound } from '../game-modes/bluff/round.ts';
import type { BetLedger } from './bets.ts';

export interface RoomState {
  room?: PublicRoomSettings;
  bluff?: BluffRound;
  deathmatch?: DeathmatchState;
  practice?: Omit<NonNullable<RoomSnapshot['practice']>, 'playerCount'>;
  statistics?: DeathmatchStatistics;
  hostToken?: string;
  npcs?: NpcRoster;
  ledger: BetLedger;
  sessions: Partial<Record<ChipOwner, string>>;
  round: RoomRound;
  wheel: WheelPhysicsState | null;
  settlement: SettlementPlan | null;
}

export function createRoomState(): RoomState {
  return { ledger: createPlayerRound(), sessions: {}, round: { id: 1, phase: 'open' }, wheel: null, settlement: null };
}

export function createWaitingRoomState(hostToken: string): RoomState {
  return {
    ...createRoomState(), ledger: createPlayerRound(() => EMPTY_CHIP_COUNTS),
    room: { phase: 'waiting', settings: DEFAULT_GAME_SETTINGS }, hostToken,
  };
}

export function roomSnapshot(state: RoomState, owner: ChipOwner, players: readonly ChipOwner[]): RoomSnapshot {
  const { round, wheel, settlement, ledger } = state;
  return {
    ...(round.phase === 'finished' && state.statistics && { statistics: state.statistics }),
    ...(state.bluff && { bluff: publicBluff(state.bluff, round.phase, owner, state.deathmatch?.players[owner]?.eliminated === false) }),
    round, wheel, settlement, bets: ledger.bets, owner, held: state.room?.phase === 'waiting' ? EMPTY_CHIP_COUNTS : ledger.wallets[owner].held,
    ...(state.room && {
      ...(state.npcs && { npcs: state.npcs }),
      room: state.room, players, deathmatch: state.deathmatch, practice: state.practice && { ...state.practice, playerCount: Object.keys(state.sessions).length },
      role: state.sessions[owner] === state.hostToken ? 'host' : 'participant',
    }),
  };
}
