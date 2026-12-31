import type {
  DeathmatchState,
  DeathmatchStatistics,
  PublicRoomSettings,
} from "../../../shared/games/roulette/public-room-state.ts";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/games/roulette/settings.ts";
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
import { publicBluff, type BluffRound } from "../games/roulette/modes/bluff/round.ts";
import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import { settleBets, type BetLedger } from "../games/roulette/bets.ts";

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
  return {
    ...createRoomState(),
    ledger: createPlayerRound(() => EMPTY_CHIP_COUNTS),
    room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
    hostToken,
  };
}

export function resetGameToWaiting(
  state: RoomState,
  settings = state.room?.settings ?? DEFAULT_GAME_SETTINGS,
) {
  state.floor = {
    phase: "floor",
    transitionId: state.floor.transitionId + 1,
    targetGameId: null,
    status: "idle",
    required: [],
    ready: [],
  };
  state.bluff = undefined;
  state.practice = undefined;
  state.deathmatch = undefined;
  state.statistics = undefined;
  state.settlement = null;
  state.wheel = null;
  state.ledger = createPlayerRound(() => EMPTY_CHIP_COUNTS);
  state.round = { id: state.round.id + 1, phase: "open" };
  state.room = { phase: "waiting", settings };
}

/** 配当を受け取った後の手持ち。台帳は変えずに、精算表のために先に計算する。 */
function holdingsAfter(
  ledger: RoomState["ledger"],
  settlement: SettlementPlan,
  players: readonly ChipOwner[],
): Partial<Record<ChipOwner, number>> {
  const settled = settleBets(ledger, settlement);
  return Object.fromEntries(
    [...new Set([...players, ...ledger.bets.map((chip) => chip.owner)])].map((owner) => [
      owner,
      purseTotal(settled.wallets[owner].held),
    ]),
  );
}

export function roomSnapshot(
  state: RoomState,
  owner: ChipOwner,
  players: readonly ChipOwner[],
  serverTime: number,
): RoomSnapshot {
  const { round, wheel, settlement, ledger } = state;
  return {
    // 締め切りや演出の時刻があるのは、参加者を募る部屋だけ。
    ...(state.room && { serverTime }),
    floor: state.floor,
    ...(round.phase === "finished" && state.statistics && { statistics: state.statistics }),
    ...(state.bluff && {
      bluff: publicBluff(
        state.bluff,
        round.phase,
        owner,
        state.deathmatch?.players[owner]?.eliminated === false,
      ),
    }),
    round,
    wheel,
    settlement,
    ...(round.phase === "settling" &&
      settlement && { holdings: holdingsAfter(ledger, settlement, players) }),
    bets: ledger.bets,
    owner,
    held: state.room?.phase === "waiting" ? EMPTY_CHIP_COUNTS : ledger.wallets[owner].held,
    ...(state.room && {
      ...(state.npcs && { npcs: state.npcs }),
      room: state.room,
      players,
      deathmatch: state.deathmatch,
      practice: state.practice && {
        ...state.practice,
        playerCount: Object.keys(state.sessions).length,
      },
      role: state.sessions[owner] === state.hostToken ? "host" : "participant",
      host: (Object.keys(state.sessions) as ChipOwner[]).find(
        (member) => state.sessions[member] === state.hostToken,
      ),
    }),
  };
}
