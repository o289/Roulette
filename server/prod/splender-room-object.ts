import type { DurableObjectState, Request } from "@cloudflare/workers-types";
import {
  createSplenderRoom,
  newSplenderRoomFromSeed,
  type SplenderRoomCheckpoint,
} from "../core/games/splender-roulette/room.ts";
import {
  isSplenderSettings,
  type SplenderReply,
  type SplenderRoomSeed,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { createDedicatedRoomObject } from "./dedicated-room-object.ts";
import { workerScheduler } from "./runtime.ts";
import { hasOldChipCounts } from "./old-chip-save.ts";

function readSeed(input: unknown): SplenderRoomSeed | null {
  const seed = input as SplenderRoomSeed | null;
  if (
    !seed ||
    !Array.isArray(seed.members) ||
    !isSplenderSettings(seed.settings) ||
    seed.members.length + seed.settings.npcPreferences.length < 2 ||
    !seed.members.some((member) => member?.id === seed.host && typeof member.token === "string")
  )
    return null;
  return seed;
}

export class SplenderRouletteRoom {
  private readonly host: ReturnType<typeof createDedicatedRoomObject>;

  constructor(context: DurableObjectState) {
    this.host = createDedicatedRoomObject<SplenderRoomCheckpoint, SplenderRoomSeed, SplenderReply>(
      context,
      {
        key: "splender-room",
        create: (checkpoint, save) =>
          createSplenderRoom(checkpoint, workerScheduler, save, Math.random, true),
        readSeed,
        fromSeed: newSplenderRoomFromSeed,
        // 試合のない保存は金額を持たないので、そのまま使う。
        outdated: ({ match }) =>
          !!match?.players.some(({ balance }) => hasOldChipCounts(balance.coin)),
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
