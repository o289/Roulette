import type { GameSettings } from '../../../shared/game-modes/settings.ts';
import type { DeathmatchState } from '../../../shared/public-room-state.ts';
import type { ChipOwner } from '../../../src/game/state/chip-model.ts';
import type { BetLedger } from '../room/bets.ts';
import { startMatch } from './deathmatch/rules.ts';
import { startJewelRace } from './jewel-race/rules.ts';
import { startPractice, type PracticeState } from './practice/rules.ts';
import { startSimple } from './simple/rules.ts';

export type StartedGameMode =
  | { readonly kind: 'practice'; readonly ledger: BetLedger; readonly practice: PracticeState }
  | { readonly kind: 'match'; readonly mode: 'deathmatch' | 'simple' | 'jewelRace'; readonly ledger: BetLedger; readonly match: DeathmatchState; readonly initialFunds: number };

export function startGameMode(settings: GameSettings, owners: readonly ChipOwner[], now: number): StartedGameMode {
  switch (settings.mode) {
    case 'practice':
      return { kind: 'practice', ...startPractice() };
    case 'deathmatch':
      return { kind: 'match', mode: settings.mode, initialFunds: settings.values.initialFunds, ...startMatch(settings.values, owners, now) };
    case 'simple':
      return { kind: 'match', mode: settings.mode, initialFunds: settings.values.initialFunds, ...startSimple(settings.values, owners, now) };
    case 'jewelRace':
      return { kind: 'match', mode: settings.mode, initialFunds: settings.values.initialFunds, ...startJewelRace(settings.values, owners, now) };
  }
}
