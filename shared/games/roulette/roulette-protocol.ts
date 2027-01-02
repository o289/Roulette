// ROULETTE の卓(専用の部屋)の命令、状態、知らせ(BET、回転、精算、ROULETTE のモード)。
import type { RoomSnapshot } from "../../protocol.ts";
import type {
  DeathmatchState,
  DeathmatchStatistics,
  PublicRoomSettings,
} from "./public-room-state.ts";
import type { BluffView, BluffVote } from "./modes/bluff.ts";
import type { SettlementPlan } from "../common/state/roulette-settlement.ts";
import type { WheelPhysicsState } from "../common/wheel/wheel-physics.ts";
import type { PlacedBetChip } from "../common/state/board-bets.ts";
import type { ChipDenomination, ChipOwner } from "../common/state/chip-model.ts";
import type { ChipCounts } from "../common/state/player-chip-wallet.ts";

export type RouletteCommand =
  | { type: "place"; betId: string; values: readonly ChipDenomination[] }
  | { type: "undo" | "start" | "confirmBet" }
  | { type: "selectBluffVote"; choice: BluffVote }
  | { type: "confirmBluffVote" | "closeBluffVote" }
  | {
      type: "exchange";
      from: ChipDenomination;
      to: ChipDenomination;
      count?: number;
    };

/** 卓が受ける命令。回の番号を付けて送る。参加の命令だけは、番号がない。 */
export type RouletteRequest =
  | (RouletteCommand & { roundId: number })
  | { type: "settlementDone"; roundId: number };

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

export type RouletteSnapshotFields = {
  round: RoomRound;
  wheel: WheelPhysicsState | null;
  settlement: SettlementPlan | null;
  bets: readonly PlacedBetChip[];
  held: ChipCounts;
  /** 精算中だけ送る、全員の配当を受け取った後の手持ち(コインの合計)。 */
  holdings?: Partial<Record<ChipOwner, number>>;
  room?: PublicRoomSettings;
  deathmatch?: DeathmatchState;
  practice?: {
    confirmed: readonly ChipOwner[];
    roundNumber: number;
    playerCount: number;
  };
  statistics?: DeathmatchStatistics;
  bluff?: BluffView;
};

/** 卓が配る状態。参加者と役割は、共通の部屋の状態が持つ。 */
export type RouletteTableSnapshot = {
  serverTime?: number;
  owner: ChipOwner;
} & RouletteSnapshotFields;

/** 画面が使う形。共通の部屋の状態と、卓の状態を1つにまとめたもの。 */
export type RouletteViewSnapshot = RoomSnapshot & RouletteSnapshotFields;

/** 卓からの知らせ。 */
export type RouletteTableMessage =
  | { type: "joined"; token: string }
  | { type: "state"; state: RouletteTableSnapshot; accepted?: RouletteCommand["type"] }
  | { type: "wheel"; roundId: number; frame: WheelPhysicsState }
  | { type: "error"; code: "invalid" | "rejected" | "full" | "not_found" | "chip_limit" };
