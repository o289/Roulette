import {
  DEFAULT_GAME_SETTINGS,
  type GameSettings,
} from "../../../../shared/game-modes/settings.ts";
import { PRACTICE_CHIP_LIMIT } from "../../../../shared/game-modes/practice.ts";
import type { RoomRound } from "../../../../shared/protocol.ts";
import type { ChipOwner } from "../../../../src/game/state/chip-model.ts";
import { createPlayerRound } from "../../../../src/game/state/player-chip-wallet.ts";
import type { RoomState } from "../../room/room-state.ts";

export type PracticeState = NonNullable<RoomState["practice"]>;

export function startPractice() {
  return {
    ledger: createPlayerRound(),
    practice: { confirmed: [], roundNumber: 1 } as PracticeState,
  };
}

export function confirmPracticeBet(practice: PracticeState, owner: ChipOwner) {
  if (practice.confirmed.includes(owner)) return null;
  return { ...practice, confirmed: [...practice.confirmed, owner] };
}

/** 確定を待つのは接続中の人だけ。2人以上という条件は、切断中の人も含む席の数で数える。 */
export function canClosePracticeBets(
  practice: PracticeState,
  connected: readonly ChipOwner[],
  phase: RoomRound["phase"],
  seated = connected.length,
) {
  return (
    phase === "open" &&
    seated >= 2 &&
    connected.length > 0 &&
    connected.every((owner) => practice.confirmed.includes(owner))
  );
}

export function exceedsPracticeChipLimit(
  bets: readonly { owner: ChipOwner }[],
  owner: ChipOwner,
  adding: number,
) {
  return bets.filter((chip) => chip.owner === owner).length + adding > PRACTICE_CHIP_LIMIT;
}

export function continuePractice(practice: PracticeState): PracticeState {
  return { confirmed: [], roundNumber: practice.roundNumber + 1 };
}

export function canEndPractice(
  isHost: boolean,
  practice: PracticeState | undefined,
): practice is PracticeState {
  return isHost && Boolean(practice);
}

export function endPracticeSettings(settings: GameSettings | undefined): GameSettings {
  const variant = settings?.variant;
  return { ...DEFAULT_GAME_SETTINGS, ...(variant && { variant }) };
}
