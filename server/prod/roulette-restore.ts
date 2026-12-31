import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import { canReleaseSeat } from "../core/games/roulette/bets.ts";
import type { createRoom } from "../core/room/room-service.ts";
import type { RoomState } from "../core/room/room-state.ts";
import type { createWheelRuntime } from "../core/games/roulette/wheel-runtime.ts";

/**
 * 保存した部屋を読み直した時に、ROULETTE の試合から見て席を空けてよいかを返す。
 *
 * 使う部品:
 * - canReleaseSeat: BETがなく、席を空けられるかを確かめる
 */
export function canReleaseRouletteSeat(state: RoomState, owner: ChipOwner) {
  return (
    !state.deathmatch &&
    !state.practice &&
    (state.room?.phase === "waiting" || canReleaseSeat(state.ledger, owner))
  );
}

/** 回転の途中で読み直した部屋を復旧する。BLUFF は続きを再生し、ほかはやり直しにする。 */
export function resumeRouletteSpin(
  room: ReturnType<typeof createRoom>,
  runtime: ReturnType<typeof createWheelRuntime>,
  roundId: number,
) {
  // 復元したWASMシミュレーションは回転途中から再開できない。固定済みBETを残して再試行する。
  if (room.bluffSpin(roundId)) void runtime.resumeBluff(roundId);
  else room.failSpin(roundId);
}
