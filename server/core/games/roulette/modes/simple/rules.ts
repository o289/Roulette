import type { GameSettings } from "../../../../../../shared/games/roulette/settings.ts";
import type { DeathmatchState } from "../../../../../../shared/games/roulette/public-room-state.ts";
import type { ChipOwner } from "../../../../../../shared/games/common/state/chip-model.ts";
import type { BetLedger } from "../../bets.ts";
import { createRankedMatch, settleRankedRound } from "../ranked/rules.ts";

type Settings = Extract<GameSettings, { mode: "simple" }>["values"];

export function startSimple(settings: Settings, owners: readonly ChipOwner[], now: number) {
  return createRankedMatch(
    settings.initialFunds,
    settings.minimumBet,
    owners,
    now + settings.betDurationSeconds * 1000,
    { roundLimit: settings.rounds },
  );
}

export function settleSimple(match: DeathmatchState, ledger: BetLedger, id: number, now: number) {
  return settleRankedRound(
    match,
    ledger,
    id,
    now,
    match.roundNumber >= match.competition!.roundLimit!,
  );
}
