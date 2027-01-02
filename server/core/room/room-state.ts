import type {
  DeathmatchState,
  DeathmatchStatistics,
  PublicRoomSettings,
} from "../../../shared/games/roulette/public-room-state.ts";
import {
  DEFAULT_GAME_SETTINGS,
  readGameSettings,
} from "../../../shared/games/roulette/settings.ts";
import type { NpcRoster } from "../../../shared/games/common/npc.ts";
import type { CasinoFloorSnapshot, RoomSnapshot } from "../../../shared/protocol.ts";
import type { RoomRound } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
} from "../../../shared/games/common/state/player-chip-wallet.ts";
import type { SettlementPlan } from "../../../shared/games/common/state/roulette-settlement.ts";
import type { WheelPhysicsState } from "../../../shared/games/common/wheel/wheel-physics.ts";
import type { BluffRound } from "../games/roulette/modes/bluff/round.ts";
import type { BetLedger } from "../games/roulette/bets.ts";
import { resetRouletteState, rouletteSnapshot } from "../games/roulette/shared-room-state.ts";

export type CasinoFloorState = CasinoFloorSnapshot;

export interface RoomState {
  floor: CasinoFloorState;
  room?: PublicRoomSettings;
  bluff?: BluffRound;
  deathmatch?: DeathmatchState;
  practice?: Omit<NonNullable<RoomSnapshot["practice"]>, "playerCount">;
  statistics?: DeathmatchStatistics;
  hostToken?: string;
  npcs?: NpcRoster;
  ledger: BetLedger;
  sessions: Partial<Record<ChipOwner, string>>;
  round: RoomRound;
  wheel: WheelPhysicsState | null;
  settlement: SettlementPlan | null;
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
    ledger: createPlayerRound(),
    sessions: {},
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
  };
}

export function createWaitingRoomState(hostToken: string): RoomState {
  const initial = createRoomState();
  return {
    ...initial,
    floor: { ...initial.floor, settings: DEFAULT_GAME_SETTINGS },
    ledger: createPlayerRound(() => EMPTY_CHIP_COUNTS),
    room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
    hostToken,
  };
}

/** 試合の状態を消して地図に戻す。渡さなければ、選んでいたルール設定を残す。 */
export function resetGameToWaiting(
  state: RoomState,
  // フロアに別のゲームの設定がある時は、今の試合の設定を残す。
  settings = readGameSettings(state.floor.settings) ??
    readGameSettings(state.room?.settings) ??
    DEFAULT_GAME_SETTINGS,
) {
  state.floor = {
    phase: "floor",
    transitionId: state.floor.transitionId + 1,
    targetGameId: null,
    status: "idle",
    required: [],
    ready: [],
    settings,
  };
  resetRouletteState(state, settings);
}

export function roomSnapshot(
  state: RoomState,
  owner: ChipOwner,
  players: readonly ChipOwner[],
  serverTime: number,
): RoomSnapshot {
  return {
    // 締め切りや演出の時刻があるのは、参加者を募る部屋だけ。
    ...(state.room && { serverTime }),
    floor: state.floor,
    ...rouletteSnapshot(state, owner, players),
    owner,
    ...(state.room && {
      ...(state.npcs && { npcs: state.npcs }),
      players,
      role: state.sessions[owner] === state.hostToken ? "host" : "participant",
      host: (Object.keys(state.sessions) as ChipOwner[]).find(
        (member) => state.sessions[member] === state.hostToken,
      ),
    }),
  };
}
