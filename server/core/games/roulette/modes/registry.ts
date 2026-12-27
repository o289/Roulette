import type { GameSettings } from "../../../../../shared/games/roulette/settings.ts";
import type { DeathmatchState } from "../../../../../shared/games/roulette/public-room-state.ts";
import type { ChipOwner } from "../../../../../shared/games/common/state/chip-model.ts";
import type { BetLedger } from "../bets.ts";
import { chooseNpcPlan, type NpcDecision } from "./deathmatch/npc-strategy.ts";
import { finishRound, startMatch } from "./deathmatch/rules.ts";
import { chooseJewelRacePlan } from "./jewel-race/npc-strategy.ts";
import { settleJewelRace, startJewelRace } from "./jewel-race/rules.ts";
import {
  canClosePracticeBets,
  canEndPractice,
  confirmPracticeBet,
  continuePractice,
  endPracticeSettings,
  startPractice,
  type PracticeState,
} from "./practice/rules.ts";
import { chooseSimplePlan } from "./simple/npc-strategy.ts";
import { settleSimple, startSimple } from "./simple/rules.ts";
// scaffold:mode-imports
import { TARGET_RACE_RULES } from "./target-race/rules.ts";
import { BLUFF_RULES } from "./bluff/rules.ts";

export type MatchGameMode = Exclude<GameSettings["mode"], "practice">;
export type StartedGameMode =
  | { readonly kind: "practice"; readonly ledger: BetLedger; readonly practice: PracticeState }
  | {
      readonly kind: "match";
      readonly mode: MatchGameMode;
      readonly ledger: BetLedger;
      readonly match: DeathmatchState;
      readonly initialFunds: number;
    };

export type NpcPlanResult = ReturnType<typeof chooseNpcPlan>;
export type NpcPlanner = (
  input: NpcDecision,
  random: () => number,
  limit: number,
  hasTime: () => boolean,
) => NpcPlanResult;

export type ServerGameModeRules = {
  start(settings: GameSettings, owners: readonly ChipOwner[], now: number): StartedGameMode;
  settle(
    settings: GameSettings,
    match: DeathmatchState,
    ledger: BetLedger,
    roundId: number,
    now: number,
  ): DeathmatchState;
  chooseNpcPlan: NpcPlanner;
};

const deathmatchRules: ServerGameModeRules = {
  start(settings, owners, now) {
    if (settings.mode !== "deathmatch")
      throw new TypeError("Death Match rules received different settings");
    return {
      kind: "match",
      mode: settings.mode,
      initialFunds: settings.values.initialFunds,
      ...startMatch(settings.values, owners, now),
    };
  },
  settle(settings, match, ledger, _roundId, now) {
    if (settings.mode !== "deathmatch")
      throw new TypeError("Death Match rules received different settings");
    return finishRound(match, ledger, settings.values, now);
  },
  chooseNpcPlan,
};

const simpleRules: ServerGameModeRules = {
  start(settings, owners, now) {
    if (settings.mode !== "simple") throw new TypeError("SIMPLE rules received different settings");
    return {
      kind: "match",
      mode: settings.mode,
      initialFunds: settings.values.initialFunds,
      ...startSimple(settings.values, owners, now),
    };
  },
  settle(settings, match, ledger, roundId, now) {
    if (settings.mode !== "simple") throw new TypeError("SIMPLE rules received different settings");
    return settleSimple(match, ledger, roundId, now);
  },
  chooseNpcPlan: chooseSimplePlan,
};

const jewelRaceRules: ServerGameModeRules = {
  start(settings, owners, now) {
    if (settings.mode !== "jewelRace")
      throw new TypeError("JEWEL RACE rules received different settings");
    return {
      kind: "match",
      mode: settings.mode,
      initialFunds: settings.values.initialFunds,
      ...startJewelRace(settings.values, owners, now),
    };
  },
  settle(settings, match, ledger, roundId, now) {
    if (settings.mode !== "jewelRace")
      throw new TypeError("JEWEL RACE rules received different settings");
    return settleJewelRace(match, ledger, roundId, now);
  },
  chooseNpcPlan: chooseJewelRacePlan,
};

const practiceRules: ServerGameModeRules = {
  start() {
    return { kind: "practice", ...startPractice() };
  },
  settle(_settings, match) {
    return match;
  },
  chooseNpcPlan,
};

export const SERVER_GAME_MODES: Record<GameSettings["mode"], ServerGameModeRules> = {
  deathmatch: deathmatchRules,
  simple: simpleRules,
  jewelRace: jewelRaceRules,
  practice: practiceRules,
  bluff: BLUFF_RULES,
  "target-race": TARGET_RACE_RULES,
  // scaffold:mode-entries
};

export function getServerGameModeRules(mode: GameSettings["mode"]): ServerGameModeRules {
  return SERVER_GAME_MODES[mode];
}

export function startGameMode(
  settings: GameSettings,
  owners: readonly ChipOwner[],
  now: number,
): StartedGameMode {
  return getServerGameModeRules(settings.mode).start(settings, owners, now);
}

export function settleGameMode(
  settings: GameSettings,
  match: DeathmatchState,
  ledger: BetLedger,
  roundId: number,
  now: number,
) {
  return getServerGameModeRules(settings.mode).settle(settings, match, ledger, roundId, now);
}

export {
  canClosePracticeBets,
  canEndPractice,
  confirmPracticeBet,
  continuePractice,
  endPracticeSettings,
};
