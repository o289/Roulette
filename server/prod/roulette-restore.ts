import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
} from "../../shared/games/common/state/player-chip-wallet.ts";
import { hasOldChipCounts } from "./old-chip-save.ts";
import { canReleaseSeat } from "../core/games/roulette/bets.ts";
import type { createRoom } from "../core/room/room-service.ts";
import { resetGameToWaiting, type RoomState } from "../core/room/room-state.ts";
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

/**
 * 古い形の保存を、今の額面の形にする。古い形でなければ、何もしないで `false`。
 * 試合中(専用の部屋で遊んでいる場合も含む)なら、試合をやめて待機室に戻す(設定、席、NPC は残す)。
 * 待機中なら、手持ちを今の形にする。
 */
export function upgradeOldChipRoom(state: RoomState) {
  if (!Object.values(state.ledger.wallets).some(({ held }) => hasOldChipCounts(held))) return false;
  if (state.room && (state.room.phase !== "waiting" || state.floor.started))
    resetGameToWaiting(state);
  else state.ledger = createPlayerRound(() => EMPTY_CHIP_COUNTS);
  return true;
}

/**
 * `floor.settings` のない保存(公開前の形)は、待機中の設定を `room.settings` に持つので、移す。
 * 別のゲームの画面にいる部屋には移さない。移したら `true`。
 */
export function moveOldRoomSettings(state: RoomState) {
  const { floor, room } = state;
  const elsewhere = floor.phase === "game" && floor.targetGameId !== "roulette";
  if (floor.settings !== undefined || !room || elsewhere) return false;
  state.floor = { ...floor, settings: room.settings };
  return true;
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
