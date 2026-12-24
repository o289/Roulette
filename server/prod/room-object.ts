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
import { roundAlarmDelay, workerScheduler } from "./runtime.ts";
import { unpackCheckpoint } from "./checkpoint-pack.ts";
import { saveCheckpoint } from "./save-checkpoint.ts";

declare const Response: typeof WorkerResponse;

interface Env {
  SPLENDER_ROOMS: DurableObjectNamespace;
}

const STATE_KEY = "room";
type Checkpoint = { state: RoomState; alarmAt: number | null };
type GameRoom = ReturnType<typeof createRoom>;

export class RouletteRoom {
  private state = createRoomState();
  private initialized = false;
  private alarmAt: number | null = null;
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
          if (this.alarmAt === null) void this.context.storage.deleteAlarm();
          else void this.context.storage.setAlarm(this.alarmAt);
        }
        void saveCheckpoint<Checkpoint>(this.context.storage, STATE_KEY, {
          state,
          alarmAt: this.alarmAt,
        });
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
        onDelete: () => {
          this.initialized = false;
          this.alarmAt = null;
          this.runtime.dispose();
          if (roomId)
            void this.env.SPLENDER_ROOMS.getByName(roomId)
              .fetch("https://splender.internal/reset", { method: "POST" })
              .catch(() => {});
          void this.context.blockConcurrencyWhile(async () => {
            await this.context.storage.deleteAlarm();
            await this.context.storage.deleteAll();
          });
        },
      },
    );
    this.runtime = createWheelRuntime(this.room, console, workerScheduler);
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
      await this.context.storage.put(STATE_KEY, {
        state: this.state,
        alarmAt: null,
      } satisfies Checkpoint);
      return new Response(null, { status: 201 });
    }
    if (!this.initialized && path !== `/api/rooms/${ROOM_ID}/ws`) {
      return upgradeRoomConnection((send) => {
        send({ type: "error", code: "not_found" });
        return { receive() {}, disconnect() {} };
      });
    }
    return upgradeRoomConnection((send) =>
      this.room.connect(send, (id) => this.runtime.playRound(id)),
    );
  }

  async alarm() {
    if (this.alarmAt === null) return;
    if (Date.now() < this.alarmAt) {
      await this.context.storage.setAlarm(this.alarmAt);
      return;
    }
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
  }
}
