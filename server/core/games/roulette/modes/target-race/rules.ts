import { chipValue } from "../../../../../../shared/games/common/state/chip-exchange.ts";
import { participants } from "../deathmatch/rules.ts";
import { createRankedMatch, settleRankedRound } from "../ranked/rules.ts";
import type { ServerGameModeRules } from "../registry.ts";
import { chooseTargetRacePlan } from "./npc-strategy.ts";

export const TARGET_RACE_RULES: ServerGameModeRules = {
  start(settings, owners, now) {
    if (settings.mode !== "target-race")
      throw new TypeError("TARGET RACE rules received different settings");
    const { initialFunds, minimumBet, betDurationSeconds, targetAssets } = settings.values;
    const { ledger, match } = createRankedMatch(
      initialFunds,
      minimumBet,
      owners,
      now + betDurationSeconds * 1000,
      { targetAssets },
    );
    return { kind: "match", mode: settings.mode, ledger, match, initialFunds };
  },
  settle(settings, match, ledger, roundId, now) {
    if (settings.mode !== "target-race")
      throw new TypeError("TARGET RACE rules received different settings");
    const targetReached = participants(match).some(
      ([owner, player]) =>
        !player.eliminated && chipValue(ledger.wallets[owner].held) >= settings.values.targetAssets,
    );
    return settleRankedRound(match, ledger, roundId, now, targetReached, true);
  },
  chooseNpcPlan: chooseTargetRacePlan,
};
