import type { NpcPreference, NpcRoster } from "./games/common/npc.ts";
import type { ChipOwner } from "./games/common/state/chip-model.ts";
import { casinoRoomPath, type CasinoGameId } from "./casino-games.ts";
export const ROOMS_PATH = "/api/rooms";
export const roomSocketPath = (id: string) => `${ROOMS_PATH}/${encodeURIComponent(id)}/ws`;
/** ゲーム専用の部屋の接続先。 */
export const dedicatedSocketPath = (id: string, gameId: CasinoGameId) =>
  `${ROOMS_PATH}/${encodeURIComponent(id)}/${casinoRoomPath(gameId)}/ws`;
export const ROOM_CODE_LENGTH = 6;
const ROOM_CODE = new RegExp(`^(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*[0-9])[A-Z0-9]{${ROOM_CODE_LENGTH}}$`);
export const isRoomId = (id: string) =>
  ROOM_CODE.test(id) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export type CreatedRoom = { roomId: string; token: string };

/** 参加者を募る部屋での役割。 */
export type RoomRole = "host" | "participant";

/** どのゲームの部屋でも使う命令(フロア、ゲームの開始と終了、NPC)。回の番号を付けて送る。 */
export type RoomCommand =
  | { type: "enterGame"; gameId: CasinoGameId; transitionId: number }
  | { type: "startSelectedGame"; gameId: CasinoGameId }
  | {
      type: "updateSelectedGameSettings";
      gameId: CasinoGameId;
      settings: unknown;
    }
  | { type: "gameReady"; transitionId: number }
  | { type: "gameFailed"; transitionId: number }
  | { type: "returnToFloor"; transitionId: number }
  | { type: "startGame" }
  | { type: "rematch" }
  | { type: "returnToWaiting" }
  | { type: "returnToSettings" }
  | { type: "addNpc" }
  | { type: "removeNpc"; owner: ChipOwner }
  | { type: "configureNpc"; owner: ChipOwner; preference: NpcPreference };

export type RoomRequest =
  | (RoomCommand & { roundId: number })
  | { type: "join"; token?: string }
  | { type: "leave"; roundId?: number }
  /** 進行中の試合をやめる。受け付けるかは、そのゲームの部屋が決める。 */
  | { type: "abortMatch" };

export type CasinoFloorSnapshot = {
  readonly phase: "floor" | "transitioning" | "game";
  readonly transitionId: number;
  readonly targetGameId: CasinoGameId | null;
  readonly status: "idle" | "loading" | "ready" | "failed";
  readonly required: readonly ChipOwner[];
  readonly ready: readonly ChipOwner[];
  readonly started?: boolean;
  readonly settings?: unknown;
};

export type RoomSnapshot = {
  /** 送った時のサーバーの時刻。端末の時計のずれを補うために使う。 */
  serverTime?: number;
  floor?: CasinoFloorSnapshot;
  /** 古い命令を断るための番号。 */
  round: { id: number };
  owner: ChipOwner;
  /** 役割、ホスト、参加者は、参加者を募る部屋だけが持つ。 */
  role?: RoomRole;
  host?: ChipOwner;
  players?: readonly ChipOwner[];
  npcs?: NpcRoster;
};

export type RoomMessage =
  | { type: "joined"; token: string; state: RoomSnapshot }
  | {
      type: "state";
      state: RoomSnapshot;
      accepted?: RoomCommand["type"] | "abortMatch";
    }
  | { type: "left" }
  | { type: "roomClosed" }
  | { type: "error"; code: "invalid" | "rejected" | "full" | "not_found" | "replaced" };
