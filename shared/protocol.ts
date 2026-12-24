import type {
  DeathmatchState,
  DeathmatchStatistics,
  PublicRoomSettings,
  RoomRole,
} from "./public-room-state.ts";
import type { NpcPreference, NpcRoster } from "./game-modes/npc.ts";
import type { BluffView, BluffVote } from "./game-modes/bluff.ts";
import type { GameSettings } from "./game-modes/settings.ts";
import type { SettlementPlan } from "../src/game/state/roulette-settlement.ts";
import type { WheelPhysicsState } from "../src/game/wheel/wheel-physics.ts";
import type { PlacedBetChip } from "../src/game/state/board-bets.ts";
import type { ChipDenomination, ChipOwner } from "../src/game/state/chip-model.ts";
import type { ChipCounts } from "../src/game/state/player-chip-wallet.ts";
import type { CasinoGameId } from "./casino-games.ts";

export const ROOM_ID = "roulette";
export const ROOMS_PATH = "/api/rooms";
export const roomSocketPath = (id: string) => `${ROOMS_PATH}/${encodeURIComponent(id)}/ws`;
export const ROOM_SOCKET_PATH = roomSocketPath(ROOM_ID);
export const ROOM_CODE_LENGTH = 6;
const ROOM_CODE = new RegExp(`^(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*[0-9])[A-Z0-9]{${ROOM_CODE_LENGTH}}$`);
export const isRoomId = (id: string) =>
  id === ROOM_ID ||
  ROOM_CODE.test(id) ||
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export type CreatedRoom = { roomId: string; token: string };

export type RoomCommand =
  | { type: "place"; betId: string; values: readonly ChipDenomination[] }
  | { type: "enterGame"; gameId: CasinoGameId; transitionId: number }
  | { type: "startSelectedGame"; gameId: CasinoGameId }
  | {
      type: "updateSelectedGameSettings";
      gameId: CasinoGameId;
      settings: unknown;
    }
  | { type: "gameReady" | "gameFailed"; transitionId: number }
  | { type: "returnToFloor"; transitionId: number }
  | {
      type:
        | "undo"
        | "start"
        | "confirmBet"
        | "startGame"
        | "rematch"
        | "returnToWaiting"
        | "returnToSettings";
    }
  | { type: "selectBluffVote"; choice: BluffVote }
  | { type: "confirmBluffVote" | "closeBluffVote" }
  | { type: "addNpc" }
  | { type: "removeNpc"; owner: ChipOwner }
  | { type: "configureNpc"; owner: ChipOwner; preference: NpcPreference }
  | { type: "updateSettings"; settings: GameSettings }
  | {
      type: "exchange";
      from: ChipDenomination;
      to: ChipDenomination;
      count?: number;
    };

export type RoomRequest =
  | (RoomCommand & { roundId: number })
  | { type: "join"; token?: string }
  | { type: "settlementDone"; roundId: number }
  | { type: "leave"; roundId?: number }
  | { type: "endPractice" };

export type RoomRound =
  | {
      id: number;
      phase: "open" | "closed" | "spinning" | "retry" | "bluffPreparing" | "bluffRole";
    }
  | {
      id: number;
      phase:
        | "result"
        | "settling"
        | "elimination"
        | "presentation"
        | "bluffDiscussion"
        | "bluffVoting"
        | "bluffVotes"
        | "bluffIdentity";
      number: number;
    }
  | { id: number; phase: "finished"; number?: number };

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
  round: RoomRound;
  wheel: WheelPhysicsState | null;
  settlement: SettlementPlan | null;
  bets: readonly PlacedBetChip[];
  owner: ChipOwner;
  held: ChipCounts;
  /** 精算中だけ送る、全員の配当を受け取った後の手持ち(コインの合計)。 */
  holdings?: Partial<Record<ChipOwner, number>>;
  role?: RoomRole;
  host?: ChipOwner;
  room?: PublicRoomSettings;
  players?: readonly ChipOwner[];
  npcs?: NpcRoster;
  deathmatch?: DeathmatchState;
  practice?: {
    confirmed: readonly ChipOwner[];
    roundNumber: number;
    playerCount: number;
  };
  statistics?: DeathmatchStatistics;
  bluff?: BluffView;
};

export type RoomMessage =
  | { type: "wheel"; roundId: number; frame: WheelPhysicsState }
  | { type: "joined"; token: string; state: RoomSnapshot }
  | {
      type: "state";
      state: RoomSnapshot;
      accepted?: RoomCommand["type"] | "endPractice";
    }
  | { type: "left" }
  | { type: "roomClosed" }
  | {
      type: "error";
      code: "invalid" | "rejected" | "full" | "not_found" | "chip_limit" | "replaced";
    };
