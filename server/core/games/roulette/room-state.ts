/**
 * ROULETTE の卓の状態の組み立て、作り直し、配る形。
 */
import type { NpcRoster } from "../../../../shared/games/common/npc.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
} from "../../../../shared/games/common/state/player-chip-wallet.ts";
import type { SettlementPlan } from "../../../../shared/games/common/state/roulette-settlement.ts";
import { purseTotal } from "../../../../shared/games/common/chip-purse.ts";
import type { WheelPhysicsState } from "../../../../shared/games/common/wheel/wheel-physics.ts";
import type {
  DeathmatchState,
  DeathmatchStatistics,
  PublicRoomSettings,
} from "../../../../shared/games/roulette/public-room-state.ts";
import type {
  RoomRound,
  RouletteSnapshotFields,
} from "../../../../shared/games/roulette/roulette-protocol.ts";
import { settleBets, type BetLedger } from "./bets.ts";
import { publicBluff, type BluffRound } from "./modes/bluff/round.ts";

export type RouletteState = {
  /** 参加者を募る部屋だけが持つ。ない卓は、参加者を決めずに BET から始める。 */
  room?: PublicRoomSettings;
  bluff?: BluffRound;
  deathmatch?: DeathmatchState;
  practice?: Omit<NonNullable<RouletteSnapshotFields["practice"]>, "playerCount">;
  statistics?: DeathmatchStatistics;
  hostToken?: string;
  npcs?: NpcRoster;
  ledger: BetLedger;
  sessions: Partial<Record<ChipOwner, string>>;
  round: RoomRound;
  wheel: WheelPhysicsState | null;
  settlement: SettlementPlan | null;
  /** 共通の部屋が「次の試合」を頼んだ番号のうち、最後に始まったもの。 */
  request?: number;
  /** 開始の内容が再戦か。開始すると消す。 */
  replay?: boolean;
};

export function createRouletteState(): RouletteState {
  return {
    ledger: createPlayerRound(),
    sessions: {},
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
  };
}

/** 試合の状態を消し、待機の状態にする。 */
export function resetRouletteState(state: RouletteState, settings: PublicRoomSettings["settings"]) {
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
  ledger: BetLedger,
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

/** その席の人に配る、卓の状態の項目。 */
export function rouletteSnapshot(
  state: RouletteState,
  owner: ChipOwner,
  players: readonly ChipOwner[],
): RouletteSnapshotFields {
  const { round, wheel, settlement, ledger } = state;
  return {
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
    held: state.room?.phase === "waiting" ? EMPTY_CHIP_COUNTS : ledger.wallets[owner].held,
    ...(state.room && {
      room: state.room,
      deathmatch: state.deathmatch,
      practice: state.practice && {
        ...state.practice,
        playerCount: Object.keys(state.sessions).length,
      },
    }),
  };
}
