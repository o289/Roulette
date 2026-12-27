import type {
  DurableObjectState,
  Request,
  Response as WorkerResponse,
} from "@cloudflare/workers-types";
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
import { upgradeRoomConnection } from "./connection.ts";
import { workerScheduler } from "./runtime.ts";

declare const Response: typeof WorkerResponse;
const KEY = "splender-room";

export class SplenderRouletteRoom {
  private room: ReturnType<typeof createSplenderRoom> | undefined;

  constructor(private readonly context: DurableObjectState) {
    void context.blockConcurrencyWhile(async () => {
      const record = await context.storage.get<SplenderRoomCheckpoint>(KEY);
      if (record) this.bind(record);
    });
  }

  private bind(record: SplenderRoomCheckpoint) {
    this.room = createSplenderRoom(
      record,
      workerScheduler,
      (data, wake) => {
        void this.context.storage.put(KEY, data);
        if (wake === null) void this.context.storage.deleteAlarm();
        else void this.context.storage.setAlarm(wake);
      },
      Math.random,
      true,
    );
  }

  async fetch(request: Request): Promise<WorkerResponse> {
    const path = new URL(request.url).pathname;
    if (path === "/start" && request.method === "POST") {
      let seed: SplenderRoomSeed;
      try {
        seed = (await request.json()) as SplenderRoomSeed;
      } catch {
        return new Response("Invalid seed", { status: 400 });
      }
      if (
        !seed ||
        !Array.isArray(seed.members) ||
        !isSplenderSettings(seed.settings) ||
        seed.members.length + seed.settings.npcPreferences.length < 2 ||
        !seed.members.some((member) => member?.id === seed.host && typeof member.token === "string")
      ) {
        return new Response("Invalid seed", { status: 400 });
      }
      return this.context.blockConcurrencyWhile(async () => {
        this.room?.dispose();
        const checkpoint = newSplenderRoomFromSeed(seed);
        this.bind(checkpoint);
        if (!this.room?.startFromCommon()) {
          this.room?.dispose();
          this.room = undefined;
          await this.context.storage.deleteAlarm();
          await this.context.storage.delete(KEY);
          return new Response(null, { status: 409 });
        }
        await this.context.storage.put(KEY, checkpoint);
        return new Response(null, { status: 204 });
      });
    }
    if (path === "/reset" && request.method === "POST") {
      return this.context.blockConcurrencyWhile(async () => {
        this.room?.dispose();
        this.room = undefined;
        await this.context.storage.deleteAlarm();
        await this.context.storage.delete(KEY);
        return new Response(null, { status: 204 });
      });
    }
    if (path === "/status" && request.method === "GET") {
      return new Response(JSON.stringify({ phase: this.room?.getPhase() ?? null }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    return upgradeRoomConnection<SplenderReply>((send) => {
      if (this.room) return this.room.connect(send);
      send({ type: "error", code: "not_found" });
      return { receive() {}, disconnect() {} };
    });
  }

  alarm() {
    this.room?.resume();
  }
}
