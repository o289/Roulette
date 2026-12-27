import { requiredStake } from "../../../../../../shared/games/roulette/public-room-state.ts";
import { chooseNpcPlan, type NpcDecision } from "../deathmatch/npc-strategy.ts";

export function chooseSimplePlan(
  input: NpcDecision,
  random: () => number,
  limit: number,
  hasTime: () => boolean,
  expectedPayoutRetention = 1,
) {
  const competition = input.match.competition!;
  const player = input.match.players[input.owner]!;
  const standing = competition.standings.find((entry) => entry.owner === input.owner);
  const leadAssets = competition.standings[0]?.assets ?? player.assets;
  const roundsLeft = competition.roundLimit! - input.match.roundNumber + 1;
  const pressure = 1 / Math.max(1, roundsLeft);
  const gap = Math.max(0, leadAssets - player.assets) / Math.max(1, leadAssets);
  return chooseNpcPlan(input, random, limit, hasTime, {
    minimum: requiredStake(input.match, input.owner),
    survivalThreshold: 1,
    shareAdjustment:
      (standing?.rank === 1 ? -0.22 * pressure : gap * (0.2 + pressure * 0.35)) -
      (1 - expectedPayoutRetention) * 0.35,
    growthWeight: expectedPayoutRetention,
    rankWeight: 0.7 + pressure * (input.personality === "strategic" ? 3 : 1.8),
  });
}
