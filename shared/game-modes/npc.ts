import type { ChipOwner } from "../games/common/state/chip-model.ts";

export type NpcRoster = Partial<Record<ChipOwner, NpcSeat>>;

export const NPC_PERSONALITIES = {
  cautious: "堅実型",
  balanced: "バランス型",
  aggressive: "攻撃型",
  gambler: "ギャンブラー型",
  strategic: "戦略型",
} as const;

export type NpcPersonality = keyof typeof NPC_PERSONALITIES;
export type NpcPreference = NpcPersonality | "random";
export type NpcSeat = { number: number; preference: NpcPreference; personality?: NpcPersonality };

export function isNpcPreference(value: unknown): value is NpcPreference {
  return (
    value === "random" || (typeof value === "string" && Object.hasOwn(NPC_PERSONALITIES, value))
  );
}

export const npcLabel = (npc: NpcSeat) => "NPC " + String(npc.number).padStart(2, "0");
export const npcPersonalityLabel = (npc: NpcSeat) =>
  npc.personality
    ? NPC_PERSONALITIES[npc.personality]
    : npc.preference === "random"
      ? "ランダム"
      : NPC_PERSONALITIES[npc.preference];
