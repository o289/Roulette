import type { NpcRoster } from "../../../shared/games/common/npc.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { CasinoFloorSnapshot, RoomSnapshot } from "../../../shared/protocol.ts";
import { defaultRoomSettings } from "../casino-games/registry.ts";

export type CasinoFloorState = CasinoFloorSnapshot;

export interface RoomState {
  floor: CasinoFloorState;
  /** 古い命令を断るための番号。 */
  round: { id: number };
  hostToken?: string;
  npcs?: NpcRoster;
  sessions: Partial<Record<ChipOwner, string>>;
  /** 「次の試合」を頼むたびに進む番号。 */
  request?: number;
  /** 返事も聞き直しの答えもなかった「次の試合」。次に頼む前に、聞き直す。 */
  unanswered?: { request: number; members: ChipOwner[] };
}

export function createRoomState(): RoomState {
  return {
    floor: {
      phase: "floor",
      transitionId: 0,
      targetGameId: null,
      status: "idle",
      required: [],
      ready: [],
    },
    sessions: {},
    round: { id: 1 },
  };
}

export function createWaitingRoomState(hostToken: string): RoomState {
  const initial = createRoomState();
  return {
    ...initial,
    floor: { ...initial.floor, settings: defaultRoomSettings() },
    hostToken,
  };
}

/** 地図に戻す。渡した設定は、地図に戻った後も残る。 */
export function resetToFloor(state: RoomState, settings: unknown) {
  state.floor = {
    phase: "floor",
    transitionId: state.floor.transitionId + 1,
    targetGameId: null,
    status: "idle",
    required: [],
    ready: [],
    settings,
  };
  state.round = { id: state.round.id + 1 };
}

export function roomSnapshot(
  state: RoomState,
  owner: ChipOwner,
  players: readonly ChipOwner[],
  serverTime: number,
): RoomSnapshot {
  const hosted = state.hostToken !== undefined;
  return {
    // 締め切りや演出の時刻があるのは、参加者を募る部屋だけ。
    ...(hosted && { serverTime }),
    floor: state.floor,
    round: state.round,
    owner,
    ...(hosted && {
      ...(state.npcs && { npcs: state.npcs }),
      players,
      role: state.sessions[owner] === state.hostToken ? "host" : "participant",
      host: (Object.keys(state.sessions) as ChipOwner[]).find(
        (member) => state.sessions[member] === state.hostToken,
      ),
    }),
  };
}
