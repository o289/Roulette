import type { GameSettings } from "../../../../../../shared/games/roulette/settings.ts";
import type { DeathmatchState } from "../../../../../../shared/games/roulette/public-room-state.ts";
import { jewelPocket } from "../../../../../../shared/games/common/roulette.ts";
import type { ChipOwner } from "../../../../../../shared/games/common/state/chip-model.ts";
import type { BetLedger } from "../../bets.ts";
import { createRankedMatch, settleRankedRound } from "../ranked/rules.ts";

type Settings = Extract<GameSettings, { mode: "jewelRace" }>["values"];

export function startJewelRace(settings: Settings, owners: readonly ChipOwner[], now: number) {
  return createRankedMatch(
    settings.initialFunds,
    settings.minimumBet,
    owners,
    now + settings.betDurationSeconds * 1000,
    { jewels: { count: 0, target: settings.jewelTarget } },
  );
}

export function recordJewel(
  match: DeathmatchState,
  roundId: number,
  winningPocket: number,
  startsAt: number,
): DeathmatchState {
  const competition = match.competition;
  const jewels = competition?.jewels;
  const jewel = jewelPocket(winningPocket);
  if (
    !jewel ||
    !competition ||
    !jewels ||
    jewels.count >= jewels.target ||
    (jewels.reveal && jewels.reveal.roundId >= roundId)
  )
    return match;
  return {
    ...match,
    competition: {
      ...competition,
      jewels: {
        ...jewels,
        count: jewels.count + 1,
        reveal: { roundId, pocket: jewel.id, startsAt },
      },
    },
  };
}

export function settleJewelRace(
  match: DeathmatchState,
  ledger: BetLedger,
  id: number,
  now: number,
) {
  const { count, target } = match.competition!.jewels!;
  return settleRankedRound(match, ledger, id, now, count >= target, true);
}
