import { npcLabel, npcPersonalityLabel, type NpcSeat } from "../../../shared/games/common/npc.ts";
import {
  CHIP_PLAYER_NUMBERS,
  type ChipOwner,
} from "../../../shared/games/common/state/chip-model.ts";

/** 画面に出すプレイヤー名。NPC は番号と性格、人は PLAYER と席の番号。 */
export function playerLabel(owner: ChipOwner, npc?: NpcSeat, showPersonality = true): string {
  if (!npc) return "PLAYER " + String(CHIP_PLAYER_NUMBERS[owner]).padStart(2, "0");
  return showPersonality ? npcLabel(npc) + " · " + npcPersonalityLabel(npc) : npcLabel(npc);
}
