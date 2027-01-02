import type { RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type {
  RouletteCommand,
  RouletteTableMessage,
} from "../../../../shared/games/roulette/roulette-protocol.ts";
import type { Scheduler } from "../../ports/scheduler.ts";
import type { RouletteState } from "./room-state.ts";

export type SendTableMessage = (message: RouletteTableMessage) => void;

export type Seat = { owner: ChipOwner; token: string; send: SendTableMessage | null };

/** 回転と時間の予約を受け持つ、外側の係。 */
export type RoundDriver = {
  after: Scheduler["after"];
  playRound(roundId: number): void;
  cancelRound?(): void;
  prepareBluff?(roundId: number): void;
};

export type Accepted = RouletteCommand["type"];

/** 卓が、ROULETTEの進行へ渡すもの。 */
export type RoomHost = {
  state: RouletteState;
  seats: ReadonlyMap<ChipOwner, Seat>;
  now(): number;
  random(): number;
  npcRandom(): number;
  isDeleted(): boolean;
  driver(): RoundDriver | undefined;
  publishState(sender?: Seat, accepted?: Accepted): void;
};

/** 進行の中の各部品が使うもの。 */
export type RoomContext = RoomHost & {
  livePlayers(): ChipOwner[];
  rouletteVariant(): RouletteVariant;
};
