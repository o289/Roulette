import type { ChipOwner } from "./state/chip-model.ts";

export type NpcRoster = Partial<Record<ChipOwner, NpcSeat>>;

export const NPC_PERSONALITIES = {
  cautious: "堅実型",
  balanced: "バランス型",
  aggressive: "攻撃型",
  gambler: "ギャンブラー型",
  strategic: "戦略型",
} as const;

export type NpcPersonality = keyof typeof NPC_PERSONALITIES;

/**
 * リスクの低い順。各ゲームの性格ごとの数値は、この順に大きくする。
 *
 * - cautious(堅実型): 小さく賭けて、負けないことを優先する
 * - balanced(バランス型): ほどほどに賭ける
 * - strategic(戦略型): ほかの参加者や先の展開を見て賭ける
 * - aggressive(攻撃型): 大きく賭けて、早く勝ちに行く
 * - gambler(ギャンブラー型): 最も大きく賭ける
 */
export const NPC_RISK_ORDER = [
  "cautious",
  "balanced",
  "strategic",
  "aggressive",
  "gambler",
] as const satisfies readonly NpcPersonality[];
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
