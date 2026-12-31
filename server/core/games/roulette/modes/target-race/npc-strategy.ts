import { requiredStake } from "../../../../../../shared/games/roulette/public-room-state.ts";
import { chooseNpcPlan, type NpcDecision } from "../deathmatch/npc-strategy.ts";

const priority = { cautious: 1.8, balanced: 3.2, aggressive: 4.5, gambler: 4.9, strategic: 5.3 };

export function chooseTargetRacePlan(
  input: NpcDecision,
  random: () => number,
  limit: number,
  hasTime: () => boolean,
) {
  const { match, owner, personality } = input;
  const targetAssets = match.competition?.targetAssets;
  const own = match.players[owner];
  if (!targetAssets || !own || own.eliminated || own.confirmed) return;
  const standing = match.competition?.standings.find((entry) => entry.owner === owner);
  const rivals = Object.entries(match.players).filter(
    ([seat, player]) => seat !== owner && !player.eliminated,
  );
  const leader = Math.max(own.assets, ...rivals.map(([, player]) => player.assets));
  const gap = Math.max(0, leader - own.assets) / targetAssets;
  const near = Math.min(1, leader / targetAssets);
  return chooseNpcPlan(input, random, limit, hasTime, {
    minimum: requiredStake(match, owner),
    survivalThreshold: 1,
    shareAdjustment: gap * (0.16 + near * 0.16) - (standing?.rank === 1 ? near * 0.12 : 0),
    rankWeight: 0.5 + near * 0.8,
    target: { assets: targetAssets, weight: priority[personality] * (0.5 + near) },
  });
}
