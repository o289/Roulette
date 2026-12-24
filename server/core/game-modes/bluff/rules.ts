import type { ServerGameModeRules } from "../registry.ts";
import { createRankedMatch, settleRankedRound } from "../ranked/rules.ts";
import { chooseInnocentPlan } from "./npc-strategy.ts";

export const BLUFF_RULES: ServerGameModeRules = {
  start(settings, owners, now) {
    if (settings.mode !== "bluff") throw new TypeError("bluff rules received different settings");
    const { initialFunds, minimumBet, betDurationSeconds, rounds } = settings.values;
    const { ledger, match } = createRankedMatch(
      initialFunds,
      minimumBet,
      owners,
      now + betDurationSeconds * 1000,
      { roundLimit: rounds },
    );
    return { kind: "match", mode: settings.mode, ledger, match, initialFunds };
  },
  settle(settings, match, ledger, roundId, now) {
    if (settings.mode !== "bluff") throw new TypeError("bluff rules received different settings");
    return settleRankedRound(
      match,
      ledger,
      roundId,
      now,
      match.roundNumber >= match.competition!.roundLimit!,
      false,
      3,
    );
  },
  chooseNpcPlan: chooseInnocentPlan,
};
