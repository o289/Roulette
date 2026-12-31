import type { RoomMessage } from "../../../../shared/protocol.ts";
import type { RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { SendRoomMessage } from "../../ports/connection.ts";
import type { Scheduler } from "../../ports/scheduler.ts";
import type { RoomState } from "../../room/room-state.ts";

export type Seat = { owner: ChipOwner; token: string; send: SendRoomMessage | null };

/** 回転と時間の予約を受け持つ、外側の係。 */
export type RoundDriver = {
  after: Scheduler["after"];
  playRound(roundId: number): void;
  cancelRound?(): void;
  prepareBluff?(roundId: number): void;
};

export type Accepted = Extract<RoomMessage, { type: "state" }>["accepted"];

/** 共通の部屋が、ROULETTEの進行へ渡すもの。 */
export type RoomHost = {
  state: RoomState;
  seats: ReadonlyMap<ChipOwner, Seat>;
  now(): number;
  random(): number;
  npcRandom(): number;
  isDeleted(): boolean;
  driver(): RoundDriver | undefined;
  publishState(sender?: Seat, accepted?: Accepted, skip?: Seat): void;
};

/** 進行の中の各部品が使うもの。 */
export type RoomContext = RoomHost & {
  livePlayers(): ChipOwner[];
  rouletteVariant(): RouletteVariant;
};
