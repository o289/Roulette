/**
 * 公開中の版で保存した共通の部屋(試合の状態も持つ形)を、今の形にする。
 * 試合の途中の保存と、額面が4種類だった頃に始めた試合は、地図に戻す。参加者と NPC は残す。
 */
import { DEFAULT_CASINO_GAME_ID } from "../core/casino-games/registry.ts";
import type { RoomState } from "../core/room/room-state.ts";
import { hasOldChipCounts } from "./old-chip-save.ts";

/** 公開中の版の保存にある項目。試合の状態は、今は専用の部屋が持つ。 */
type OldRoomState = RoomState & {
  room?: { phase: string; settings: unknown };
  ledger?: { wallets: Record<string, { held: object }> };
  deathmatch?: unknown;
  practice?: unknown;
};

const TABLE_KEYS = [
  "room",
  "bluff",
  "deathmatch",
  "practice",
  "statistics",
  "ledger",
  "wheel",
  "settlement",
];

/** 読み直した時に、開始していない部屋の席を空けてよいか。 */
export function canReleaseSavedSeats(state: OldRoomState) {
  return (
    !state.floor.started &&
    !state.deathmatch &&
    !state.practice &&
    (!state.room || state.room.phase === "waiting")
  );
}

/** 古い形の保存なら、今の形に直して `true`。 */
export function upgradeOldRoom(state: OldRoomState) {
  if (!TABLE_KEYS.some((key) => key in state)) return false;
  const { floor, room, ledger } = state;
  const oldChips = Object.values(ledger?.wallets ?? {}).some(({ held }) => hasOldChipCounts(held));
  if ((room && room.phase !== "waiting") || (oldChips && floor.started)) {
    // 別のゲームの画面にいた部屋の `floor.settings` は、そのゲームの設定。
    const elsewhere = floor.targetGameId && floor.targetGameId !== DEFAULT_CASINO_GAME_ID;
    const settings = elsewhere ? room?.settings : (floor.settings ?? room?.settings);
    state.floor = {
      phase: "floor",
      transitionId: floor.transitionId + 1,
      targetGameId: null,
      status: "idle",
      required: [],
      ready: [],
      ...(settings !== undefined && { settings }),
    };
    state.round = { id: state.round.id + 1 };
  } else {
    // 待機中の設定を `room.settings` に持つ保存は、移す。別のゲームの画面にいる部屋には移さない。
    const elsewhere = floor.phase === "game" && floor.targetGameId !== DEFAULT_CASINO_GAME_ID;
    if (!floor.started && floor.settings === undefined && room && !elsewhere)
      state.floor = { ...floor, settings: room.settings };
    state.round = { id: state.round.id };
  }
  for (const key of TABLE_KEYS) delete (state as unknown as Record<string, unknown>)[key];
  return true;
}
