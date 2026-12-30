import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { CasinoGameMember, DedicatedRoom } from "../../casino-games/game-room.ts";
import type { Scheduler } from "../../ports/scheduler.ts";
import { createDedicatedRoom } from "../../room/dedicated-room.ts";

/** 共通の部屋から届く、開始の内容。 */
export type GrandSevenSeed = {
  host: ChipOwner;
  members: readonly CasinoGameMember[];
};

export type GrandSevenReply =
  | { type: "joined"; token: string }
  | { type: "error"; code: "not_found" | "rejected" };

const rejected: GrandSevenReply = { type: "error", code: "rejected" };

/** GRAND SEVEN の専用の部屋。中身ができるまで、命令を読まず、開始しない。 */
export function createGrandSevenRoom(
  _seed: GrandSevenSeed,
  scheduler: Scheduler,
): DedicatedRoom<GrandSevenReply> & { resume(): void } {
  const room = createDedicatedRoom<ChipOwner, never, GrandSevenReply>(scheduler, {
    read: () => null,
    unreadable: rejected,
    join: () => null,
    joined: (token) => ({ type: "joined", token }),
    entered() {},
    command() {},
    disconnected: () => undefined,
    view: () => rejected,
    save() {},
  });
  return {
    connect: room.connect,
    startFromCommon: () => false,
    getPhase: () => "waiting",
    resume() {},
    dispose: room.dispose,
  };
}
