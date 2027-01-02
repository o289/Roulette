import type {
  DurableObjectState,
  Request,
  Response as WorkerResponse,
} from "@cloudflare/workers-types";
import { createRoom } from "../core/room/room-service.ts";
import {
  createRoomState,
  createWaitingRoomState,
  type RoomState,
} from "../core/room/room-state.ts";
import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import { upgradeRoomConnection } from "./connection.ts";
import { ROOM_IDLE_MS, workerScheduler } from "./runtime.ts";
import { dedicatedRoomBindings, discardDedicatedRooms } from "./dedicated-room-binding.ts";
import { canReleaseSavedSeats, upgradeOldRoom } from "./old-room-save.ts";
import { unpackCheckpoint } from "./checkpoint-pack.ts";
import { saveCheckpoint } from "./save-checkpoint.ts";

declare const Response: typeof WorkerResponse;

const STATE_KEY = "room";
type Checkpoint = { state: RoomState; expiresAt?: number };
type GameRoom = ReturnType<typeof createRoom>;

export class RouletteRoom {
  private state = createRoomState();
  private initialized = false;
  /** この時刻に誰も接続していなければ、部屋を消す。 */
  private expiresAt = 0;
  private connections = new Set<object>();
  private room!: GameRoom;

  constructor(
    private readonly context: DurableObjectState,
    /** 専用の部屋の保存先を含む、実行環境の binding。 */
    private readonly env: object,
  ) {
    void context.blockConcurrencyWhile(async () => {
      const saved = unpackCheckpoint(await context.storage.get(STATE_KEY)) as
        | Checkpoint
        | undefined;
      if (saved) {
        this.initialized = true;
        this.state = saved.state;
        this.expiresAt = saved.expiresAt ?? Date.now() + ROOM_IDLE_MS;
      }
      this.state.floor ??= {
        phase: "floor",
        transitionId: 0,
        targetGameId: null,
        status: "idle",
        required: [],
        ready: [],
      };
      if (this.state.floor.phase === "transitioning") {
        this.state.floor = {
          ...this.state.floor,
          phase: "floor",
          status: "failed",
          transitionId: this.state.floor.transitionId + 1,
          required: [],
          ready: [],
        };
      }
      // 席の片付けは読み込んだままの状態で行い、部屋を組み立てる前に古い形を直す。
      if (canReleaseSavedSeats(this.state)) {
        for (const owner of Object.keys(this.state.sessions) as ChipOwner[])
          delete this.state.sessions[owner];
      }
      const upgraded = !!saved && upgradeOldRoom(this.state);
      this.bindRoom();
      if (upgraded) await this.save(this.state);
      // 期限のない時に保存した部屋は、起きたこの時点から期限を数える。
      if (upgraded || (saved && saved.expiresAt === undefined)) await this.schedule();
    });
  }

  private bindRoom() {
    this.room = createRoom(this.state, (state) => void this.save(state), {
      casinoGames: dedicatedRoomBindings(this.env, this.context.id.name),
      onDelete: () => void this.destroy(),
      after: workerScheduler.after,
    });
  }

  private save(state: RoomState) {
    return saveCheckpoint<Checkpoint>(this.context.storage, STATE_KEY, {
      state,
      expiresAt: this.expiresAt,
    });
  }

  /** 部屋の期限に起こしてもらう。 */
  private schedule() {
    return this.context.storage.setAlarm(this.expiresAt);
  }

  /** 接続が増減したら、期限を数え直す。 */
  private async extend() {
    if (!this.initialized) return;
    this.expiresAt = Date.now() + ROOM_IDLE_MS;
    await this.save(this.state);
    await this.schedule();
  }

  private async destroy() {
    this.initialized = false;
    this.connections.clear();
    const roomId = this.context.id.name;
    if (roomId) discardDedicatedRooms(this.env, roomId);
    await this.context.blockConcurrencyWhile(async () => {
      await this.context.storage.deleteAlarm();
      await this.context.storage.deleteAll();
    });
  }

  async fetch(request: Request): Promise<WorkerResponse> {
    const path = new URL(request.url).pathname;
    if (path === "/create" && request.method === "POST") {
      const token = await request.text();
      if (this.initialized) return new Response("Already created", { status: 409 });
      this.state = createWaitingRoomState(token);
      this.initialized = true;
      this.bindRoom();
      await this.extend();
      return new Response(null, { status: 201 });
    }
    // 作成した部屋だけを受け付ける。
    if (!this.initialized) {
      return upgradeRoomConnection((send) => {
        send({ type: "error", code: "not_found" });
        return { receive() {}, disconnect() {} };
      });
    }
    return upgradeRoomConnection((send) => {
      const connection = this.room.connect(send);
      this.connections.add(connection);
      void this.extend();
      return {
        receive: (raw) => connection.receive(raw),
        disconnect: () => {
          connection.disconnect();
          // 切断の知らせは2回届くことがある。
          if (this.connections.delete(connection)) void this.extend();
        },
      };
    });
  }

  async alarm() {
    if (!this.initialized) return;
    if (Date.now() >= this.expiresAt) {
      if (this.connections.size === 0) return this.destroy();
      return this.extend();
    }
    await this.schedule();
  }
}
