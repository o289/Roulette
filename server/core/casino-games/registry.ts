import {
  casinoRoomPath,
  type CasinoGameId,
  type EnterableGameId,
} from "../../../shared/casino-games.ts";
import type { SplenderRoomSeed } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { createSplenderGameRoom } from "../games/splender-roulette/common-room.ts";
import { createSplenderRoom, newSplenderRoomFromSeed } from "../games/splender-roulette/room.ts";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/games/roulette/settings.ts";
import { createRouletteGameRoom } from "../games/roulette/common-room.ts";
import { createRouletteRoom, newRouletteRoom, type RouletteSeed } from "../games/roulette/room.ts";
import type { Scheduler } from "../ports/scheduler.ts";
import type { CasinoGameRoom, DedicatedRoom, DedicatedRoomTransport } from "./game-room.ts";
import { createGrandSevenGameRoom as engine_grand_seven } from "../games/grand-seven/engine.ts";
import {
  createGrandSevenRoom,
  newGrandSevenRoom,
  type GrandSevenSeed,
} from "../games/grand-seven/room.ts";
// scaffold:game-engine-imports

export const DEFAULT_CASINO_GAME_ID = "roulette";

/** 部屋を作る時と、地図に戻る時の、既定のゲームのルール設定。 */
export const defaultRoomSettings = (): unknown => DEFAULT_GAME_SETTINGS;

/** 開始の内容と時計から、専用の部屋を作る。開始の内容の形は、ゲームごとに違う。 */
export type DedicatedRoomFactory = (seed: never, scheduler: Scheduler) => DedicatedRoom;

/** 専用の部屋を持つゲーム。開発サーバーはこの関数で部屋を作る。 */
export const DEDICATED_ROOMS = {
  roulette: (seed: RouletteSeed, scheduler) => createRouletteRoom(newRouletteRoom(seed), scheduler),
  "splender-roulette": (seed: SplenderRoomSeed, scheduler) =>
    createSplenderRoom(newSplenderRoomFromSeed(seed), scheduler, () => {}, Math.random, true),
  "grand-seven": (seed: GrandSevenSeed, scheduler) =>
    createGrandSevenRoom(newGrandSevenRoom(seed), scheduler),
  // scaffold:dedicated-rooms
} satisfies Partial<Record<CasinoGameId, DedicatedRoomFactory>>;

export type DedicatedGameId = keyof typeof DEDICATED_ROOMS;

/** 共通の部屋へ渡す連絡先。`DEDICATED_ROOMS` に登録したゲームだけを持てる。 */
export type CasinoGameBindings = {
  [Id in DedicatedGameId]?: DedicatedRoomTransport<Parameters<(typeof DEDICATED_ROOMS)[Id]>[0]>;
};

/** 接続先の区分から、専用の部屋を持つゲームを引く。 */
export function dedicatedGameAt(
  segment: string,
  rooms: Partial<Record<CasinoGameId, unknown>> = DEDICATED_ROOMS,
) {
  return (Object.keys(rooms) as DedicatedGameId[]).find((id) => casinoRoomPath(id) === segment);
}

export function createCasinoGameRooms(dedicated: CasinoGameBindings): Readonly<
  Partial<Record<CasinoGameId, CasinoGameRoom>> &
    // 入れるゲームは必ず書く。実行環境にない場合は undefined。
    Record<EnterableGameId, CasinoGameRoom | undefined>
> {
  return {
    roulette: dedicated.roulette && createRouletteGameRoom(dedicated.roulette),
    "splender-roulette":
      dedicated["splender-roulette"] && createSplenderGameRoom(dedicated["splender-roulette"]),
    "grand-seven": dedicated["grand-seven"] && engine_grand_seven(dedicated["grand-seven"]),
    // scaffold:game-engines
  };
}
