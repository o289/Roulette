import type { DurableObjectState, Request } from "@cloudflare/workers-types";
import {
  createGrandSevenRoom,
  type GrandSevenReply,
  type GrandSevenSeed,
} from "../core/games/grand-seven/room.ts";
import { createDedicatedRoomObject } from "./dedicated-room-object.ts";
import { workerScheduler } from "./runtime.ts";

/** GRAND SEVEN の本番の部屋。中身ができるまで、開始の内容は全部断る。 */
export class GrandSevenRoom {
  private readonly host: ReturnType<typeof createDedicatedRoomObject>;

  constructor(context: DurableObjectState) {
    this.host = createDedicatedRoomObject<GrandSevenSeed, GrandSevenSeed, GrandSevenReply>(
      context,
      {
        key: "grand-seven-room",
        create: (seed) => createGrandSevenRoom(seed, workerScheduler),
        readSeed: () => null,
        fromSeed: (seed) => seed,
        notFound: { type: "error", code: "not_found" },
      },
    );
  }

  fetch(request: Request) {
    return this.host.fetch(request);
  }

  alarm() {
    this.host.alarm();
  }
}
