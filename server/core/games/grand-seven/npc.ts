import type { NpcPersonality } from "../../../../shared/games/common/npc.ts";

/**
 * GRAND SEVEN の NPC の、性格ごとの数値。
 * risk は NPC_RISK_ORDER の順に大きくする。ゲームに必要な数値は、ここに足す。
 */
export const NPC_TRAITS = {
  cautious: { risk: 0.1 },
  balanced: { risk: 0.2 },
  strategic: { risk: 0.3 },
  aggressive: { risk: 0.4 },
  gambler: { risk: 0.5 },
} satisfies Record<NpcPersonality, { risk: number }>;
