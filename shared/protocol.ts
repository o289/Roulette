import type { RoomRole } from "./games/roulette/public-room-state.ts";
import type { NpcPreference, NpcRoster } from "./games/common/npc.ts";
import type { ChipOwner } from "./games/common/state/chip-model.ts";
import { casinoRoomPath, type CasinoGameId } from "./casino-games.ts";
// ROULETTE は共通の部屋で動くため、全体の型はここで組み立てる(読み込みのテストの例外)。
import type {
  RouletteAccepted,
  RouletteCommand,
  RouletteErrorCode,
  RouletteMessage,
  RouletteRequest,
  RouletteSnapshotFields,
} from "./games/roulette/roulette-protocol.ts";

export const ROOM_ID = "roulette";
export const ROOMS_PATH = "/api/rooms";
export const roomSocketPath = (id: string) => `${ROOMS_PATH}/${encodeURIComponent(id)}/ws`;
export const ROOM_SOCKET_PATH = roomSocketPath(ROOM_ID);
/** ゲーム専用の部屋の接続先。 */
export const dedicatedSocketPath = (id: string, gameId: CasinoGameId) =>
  `${ROOMS_PATH}/${encodeURIComponent(id)}/${casinoRoomPath(gameId)}/ws`;
export const ROOM_CODE_LENGTH = 6;
const ROOM_CODE = new RegExp(`^(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*[0-9])[A-Z0-9]{${ROOM_CODE_LENGTH}}$`);
export const isRoomId = (id: string) =>
  id === ROOM_ID ||
  ROOM_CODE.test(id) ||
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export type CreatedRoom = { roomId: string; token: string };

/** どのゲームの部屋でも使う命令(フロア、ゲームの開始と終了、NPC)。 */
export type CommonRoomCommand =
  | { type: "enterGame"; gameId: CasinoGameId; transitionId: number }
  | { type: "startSelectedGame"; gameId: CasinoGameId }
  | {
      type: "updateSelectedGameSettings";
      gameId: CasinoGameId;
      settings: unknown;
    }
  | { type: "gameReady" | "gameFailed"; transitionId: number }
  | { type: "returnToFloor"; transitionId: number }
  | { type: "startGame" | "rematch" | "returnToWaiting" | "returnToSettings" }
  | { type: "addNpc" }
  | { type: "removeNpc"; owner: ChipOwner }
  | { type: "configureNpc"; owner: ChipOwner; preference: NpcPreference };

export type RoomCommand = CommonRoomCommand | RouletteCommand;

export type RoomRequest =
  | (RoomCommand & { roundId: number })
  | { type: "join"; token?: string }
  | { type: "leave"; roundId?: number }
  | RouletteRequest;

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
  owner: ChipOwner;
  role?: RoomRole;
  host?: ChipOwner;
  players?: readonly ChipOwner[];
  npcs?: NpcRoster;
} & RouletteSnapshotFields;

export type RoomMessage =
  | RouletteMessage
  | { type: "joined"; token: string; state: RoomSnapshot }
  | {
      type: "state";
      state: RoomSnapshot;
      accepted?: RoomCommand["type"] | RouletteAccepted;
    }
  | { type: "left" }
  | { type: "roomClosed" }
  | {
      type: "error";
      code: "invalid" | "rejected" | "full" | "not_found" | "replaced" | RouletteErrorCode;
    };
