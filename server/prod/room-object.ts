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
import { createWheelRuntime } from "../core/games/roulette/wheel-runtime.ts";
import { upgradeRoomConnection } from "./connection.ts";
import { ROOM_ID } from "../../shared/protocol.ts";
import { ROOM_IDLE_MS, workerScheduler } from "./runtime.ts";
// ROULETTE は共通の部屋で動くため、ここから処理を呼ぶ(読み込みのテストの例外)。
import { rouletteAlarmAt, runRouletteAlarm } from "./roulette-alarm.ts";
import {
  canReleaseRouletteSeat,
  moveOldRoomSettings,
  resumeRouletteSpin,
  upgradeOldChipRoom,
} from "./roulette-restore.ts";
import { dedicatedRoomBindings, discardDedicatedRooms } from "./dedicated-room-binding.ts";
import { unpackCheckpoint } from "./checkpoint-pack.ts";
import { saveCheckpoint } from "./save-checkpoint.ts";

declare const Response: typeof WorkerResponse;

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
        if (!this.state.floor.started && canReleaseRouletteSeat(this.state, owner)) {
          delete this.state.sessions[owner];
        }
      }
      if (saved) moveOldRoomSettings(this.state);
      // 席の片付けは読み込んだままの状態で行い、部屋を組み立てる前に古い形を直す。
      const upgraded = !!saved && upgradeOldChipRoom(this.state);
      // 前の段階の時刻は使わない。
      if (upgraded) this.alarmAt = null;
      const phase = this.state.round.phase;
      this.bindRoom();
      if (upgraded) await this.save(this.state);
      // 期限のない時に保存した部屋は、起きたこの時点から期限を数える。
      if (upgraded || (saved && saved.expiresAt === undefined)) await this.schedule();
      if (phase === "spinning") resumeRouletteSpin(this.room, this.runtime, this.state.round.id);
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
          this.alarmAt = rouletteAlarmAt(state, this.room);
          void this.schedule();
        }
        void this.save(state);
      },
      {
        casinoGames: dedicatedRoomBindings(this.env, roomId),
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
    await runRouletteAlarm({
      room: this.room,
      runtime: this.runtime,
      restartRuntime: () => {
        this.runtime.dispose();
        this.runtime = createWheelRuntime(this.room, console, workerScheduler);
        return this.runtime;
      },
      round: this.state.round,
    });
    // 段階が変わらなかった時は、使った予約を残さず、部屋の期限だけを予約し直す。
    if (this.alarmAt === due) this.alarmAt = null;
    if (this.initialized) await this.schedule();
  }
}
