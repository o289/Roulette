import {
  NPC_PERSONALITIES,
  type NpcPersonality,
  type NpcRoster,
} from "../../../shared/game-modes/npc.ts";

export function nextNpcNumber(roster: NpcRoster) {
  const numbers = new Set(Object.values(roster).map(({ number }) => number));
  return [1, 2, 3, 4, 5].find((number) => !numbers.has(number));
}

export function drawNpcPersonalities(roster: NpcRoster, random: () => number): NpcRoster {
  const selected = new Set(Object.values(roster).map(({ preference }) => preference));
  const personalities = Object.keys(NPC_PERSONALITIES) as NpcPersonality[];
  const pool = [...personalities.filter((personality) => !selected.has(personality))];
  return Object.fromEntries(
    Object.entries(roster).map(([owner, npc]) => {
      const personality =
        npc.preference === "random"
          ? pool.splice(Math.floor(random() * pool.length), 1)[0]
          : npc.preference;
      return [owner, { ...npc, personality }];
    }),
  );
}
