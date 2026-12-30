import {
  isChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenCommand } from "../../../../shared/games/grand-seven/protocol.ts";
import { act } from "./flow.ts";
import type { Match } from "./match.ts";
import { allowedActions } from "./permissions.ts";

/** 人の操作を確かめて反映する。受け付けなければ false。再戦は部屋が扱う。 */
export function commandMatch(
  match: Match,
  id: ChipOwner,
  command: GrandSevenCommand,
  now: number,
): boolean {
  if (match.active !== id || now < match.readyAt) return false;
  const player = match.players.find((entry) => entry.id === id)!;
  const { canBet, maxBet } = allowedActions(match, player);
  switch (command.type) {
    case "betChip":
      if (!canBet || !isChipDenomination(command.value) || command.value > maxBet) return false;
      player.pendingChips.push(command.value);
      return true;
    case "undoBet":
      return player.pendingChips.pop() !== undefined;
    case "clearBet":
      if (!player.pendingChips.length) return false;
      player.pendingChips = [];
      return true;
    case "draw":
    case "cashOut":
      return act(match, command.type, now);
    default:
      return false;
  }
}
