// ROULETTE だけの命令と状態(BET、回転、精算、ROULETTE のモード)。
import type {
  DeathmatchState,
  DeathmatchStatistics,
  PublicRoomSettings,
} from "./public-room-state.ts";
import type { BluffView, BluffVote } from "./game-modes/bluff.ts";
import type { GameSettings } from "./game-modes/settings.ts";
import type { SettlementPlan } from "../src/game/state/roulette-settlement.ts";
import type { WheelPhysicsState } from "../src/game/wheel/wheel-physics.ts";
import type { PlacedBetChip } from "../src/game/state/board-bets.ts";
import type { ChipDenomination, ChipOwner } from "../src/game/state/chip-model.ts";
import type { ChipCounts } from "../src/game/state/player-chip-wallet.ts";

export type RouletteCommand =
  | { type: "place"; betId: string; values: readonly ChipDenomination[] }
  | { type: "undo" | "start" | "confirmBet" }
  | { type: "selectBluffVote"; choice: BluffVote }
  | { type: "confirmBluffVote" | "closeBluffVote" }
  | { type: "updateSettings"; settings: GameSettings }
  | {
      type: "exchange";
      from: ChipDenomination;
      to: ChipDenomination;
      count?: number;
    };

export type RouletteRequest = { type: "settlementDone"; roundId: number } | { type: "endPractice" };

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

export type RouletteMessage = { type: "wheel"; roundId: number; frame: WheelPhysicsState };

export type RouletteErrorCode = "chip_limit";
