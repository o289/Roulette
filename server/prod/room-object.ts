import type {
  DurableObjectNamespace,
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
import { canReleaseSeat } from "../core/room/bets.ts";
import type { ChipOwner } from "../../src/game/state/chip-model.ts";
import { createWheelRuntime } from "../core/room/wheel-runtime.ts";
import { upgradeRoomConnection } from "./connection.ts";
import { ROOM_ID } from "../../shared/protocol.ts";
import { ROOM_IDLE_MS, roundAlarmDelay, workerScheduler } from "./runtime.ts";
import { unpackCheckpoint } from "./checkpoint-pack.ts";
import { saveCheckpoint } from "./save-checkpoint.ts";

declare const Response: typeof WorkerResponse;

interface Env {
  SPLENDER_ROOMS: DurableObjectNamespace;
}

const STATE_KEY = "room";
type Checkpoint = { state: RoomState; alarmAt: number | null; expiresAt?: number };
type GameRoom = ReturnType<typeof createRoom>;

export class RouletteRoom {
  private state = createRoomState();
  private initialized = false;
  private alarmAt: number | null = null;
  /** この時刻に誰も接続していなければ、部屋を消す。 */
  private expiresAt = 0;
  private connections = new Set<object>();
  private room!: GameRoom;
  private runtime!: ReturnType<typeof createWheelRuntime>;

  constructor(
    private readonly context: DurableObjectState,
    private readonly env: Env,
  ) {
    void context.blockConcurrencyWhile(async () => {
      const saved = unpackCheckpoint(await context.storage.get(STATE_KEY)) as
        | Checkpoint
        | undefined;
      if (saved) {
        this.initialized = true;
        this.state = saved.state;
        this.alarmAt = saved.alarmAt;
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
      for (const owner of Object.keys(this.state.sessions) as ChipOwner[]) {
        if (
          !this.state.deathmatch &&
          !this.state.practice &&
          !this.state.floor.started &&
          (this.state.room?.phase === "waiting" || canReleaseSeat(this.state.ledger, owner))
        ) {
          delete this.state.sessions[owner];
        }
      }
      const phase = this.state.round.phase;
      this.bindRoom();
      // 期限のない時に保存した部屋は、起きたこの時点から期限を数える。
      if (saved && saved.expiresAt === undefined) await this.schedule();
      // 復元したWASMシミュレーションは回転途中から再開できない。固定済みBETを残して再試行する。
      if (phase === "spinning") {
        if (this.room.bluffSpin(this.state.round.id))
          void this.runtime.resumeBluff(this.state.round.id);
        else this.room.failSpin(this.state.round.id);
      }
    });
  }

  private bindRoom() {
    let checkpoint = this.state.round;
    const roomId = this.context.id.name;
    this.room = createRoom(
      this.state,
      (state) => {
        if (checkpoint !== state.round) {
          checkpoint = state.round;
          const delay = roundAlarmDelay(state.round.phase);
          const match = state.deathmatch;
          this.alarmAt =
            state.round.phase === "open"
              ? (match?.endsAt ?? null)
              : state.round.phase === "elimination"
                ? (match?.elimination?.endsAt ?? null)
                : state.round.phase === "presentation"
                  ? (match?.competition?.presentation?.endsAt ?? null)
                  : (this.room.bluffTransitionTime() ??
                    (delay === undefined ? null : Date.now() + delay));
          void this.schedule();
        }
        void this.save(state);
      },
      {
        casinoGames: {
          splender: {
            start: async (seed) => {
              if (!roomId) throw new Error("Common room identifier is unavailable");
              const response = await this.env.SPLENDER_ROOMS.getByName(roomId).fetch(
                "https://splender.internal/start",
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(seed),
                },
              );
              if (!response.ok) throw new Error("Splender match start failed");
            },
            reset: async () => {
              if (!roomId) return;
              const response = await this.env.SPLENDER_ROOMS.getByName(roomId).fetch(
                "https://splender.internal/reset",
                { method: "POST" },
              );
              if (!response.ok) throw new Error("Splender match reset failed");
            },
            canReturn: async () => {
              if (!roomId) return false;
              const response = await this.env.SPLENDER_ROOMS.getByName(roomId).fetch(
                "https://splender.internal/status",
              );
              if (!response.ok) return false;
              const value = (await response.json()) as { phase?: string };
              return (
                value.phase === "waiting" || value.phase === "finished" || value.phase === "invalid"
              );
            },
          },
        },
        onDelete: () => void this.destroy(),
      },
    );
    this.runtime = createWheelRuntime(this.room, console, workerScheduler);
  }

  private save(state: RoomState) {
    return saveCheckpoint<Checkpoint>(this.context.storage, STATE_KEY, {
      state,
      alarmAt: this.alarmAt,
      expiresAt: this.expiresAt,
    });
  }

  /** 予約は1つしか持てないので、段階の時刻と部屋の期限の早い方で起こしてもらう。 */
  private schedule() {
    return this.context.storage.setAlarm(Math.min(this.alarmAt ?? Infinity, this.expiresAt));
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
    this.alarmAt = null;
    this.connections.clear();
    this.runtime.dispose();
    const roomId = this.context.id.name;
    if (roomId)
      void this.env.SPLENDER_ROOMS.getByName(roomId)
        .fetch("https://splender.internal/reset", { method: "POST" })
        .catch(() => {});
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
      this.runtime.dispose();
      this.bindRoom();
      await this.extend();
      return new Response(null, { status: 201 });
    }
    // 固定の共有卓は開発用。本番は、作成した部屋だけを受け付ける。
    if (!this.initialized || path === `/api/rooms/${ROOM_ID}/ws`) {
      return upgradeRoomConnection((send) => {
        send({ type: "error", code: "not_found" });
        return { receive() {}, disconnect() {} };
      });
    }
    return upgradeRoomConnection((send) => {
      const connection = this.room.connect(send, (id) => this.runtime.playRound(id));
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
      await this.extend();
    }
    const due = this.alarmAt;
    if (due === null || Date.now() < due) return this.schedule();
    const { phase, id } = this.state.round;
    switch (phase) {
      case "open":
        this.room.expireBetting(id);
        break;
      case "closed":
        await this.runtime.startSpin(id);
        break;
      case "spinning":
        if (this.room.bluffSpin(id)) {
          this.runtime.dispose();
          this.runtime = createWheelRuntime(this.room, console, workerScheduler);
          await this.runtime.resumeBluff(id);
          break;
        }
        this.runtime.dispose();
        this.runtime = createWheelRuntime(this.room, console, workerScheduler);
        this.room.failSpin(id);
        break;
      case "result":
        this.room.beginSettlement();
        break;
      case "elimination":
        this.room.expireElimination(id);
        break;
      case "presentation":
        this.room.expirePresentation(id);
        break;
      case "bluffRole":
      case "bluffDiscussion":
      case "bluffVotes":
      case "bluffIdentity":
        this.room.expireBluff(id, phase);
        break;
      case "settling":
        this.room.expireSettlement(id);
        break;
    }
    // 段階が変わらなかった時は、使った予約を残さず、部屋の期限だけを予約し直す。
    if (this.alarmAt === due) this.alarmAt = null;
    if (this.initialized) await this.schedule();
  }
}
