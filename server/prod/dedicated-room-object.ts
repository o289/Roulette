import type {
  DurableObjectState,
  Request,
  Response as WorkerResponse,
} from "@cloudflare/workers-types";
import type { OutgoingMessage, RoomConnection } from "../core/ports/connection.ts";
import { upgradeRoomConnection } from "./connection.ts";

declare const Response: typeof WorkerResponse;

/** 本番の専用の部屋が持つ、ゲームの部屋。 */
type HostedRoom<Reply> = {
  connect(send: (reply: Reply) => void): RoomConnection;
  startFromCommon(): boolean;
  resume(): void | Promise<void>;
  getPhase(): string;
  dispose(): void;
};

type DedicatedRoomObjectRules<Checkpoint, Seed, Reply> = {
  /** 保存先の名前。 */
  key: string;
  /** discard は、部屋が自分で閉じた時に、保存と予約を消す。 */
  create(
    checkpoint: Checkpoint,
    save: (data: Checkpoint, wake: number | null) => void,
    discard: () => void,
  ): HostedRoom<Reply>;
  /** 共通の部屋から届いた開始の内容を確かめる。違う形なら null。 */
  readSeed(input: unknown): Seed | null;
  fromSeed(seed: Seed): Checkpoint;
  /** 開始していない部屋への接続に返す。 */
  notFound: Reply;
};

/**
 * ゲーム専用の部屋の、本番(Durable Object)の共通部分。
 * 保存の読み直しと書き込み、起こす時刻の予約、開始と取りやめ、接続を受け持つ。
 *
 * 使う部品:
 * - upgradeRoomConnection: WebSocket の接続を、部屋につなぐ
 */
export function createDedicatedRoomObject<Checkpoint, Seed, Reply extends OutgoingMessage>(
  context: DurableObjectState,
  rules: DedicatedRoomObjectRules<Checkpoint, Seed, Reply>,
) {
  let room: HostedRoom<Reply> | undefined;

  /** 最後に保存を頼まれた内容。開始の後の書き込みで、古い内容に戻さない。 */
  let latest: Checkpoint;

  /** 部屋を作り直す・消すたびに増やし、前の部屋からの保存を受け付けない。 */
  let generation = 0;

  function bind(checkpoint: Checkpoint) {
    latest = checkpoint;
    const current = ++generation;
    room = rules.create(
      checkpoint,
      (data, wake) => {
        if (current !== generation) return;
        latest = data;
        context.storage
          .put(rules.key, data)
          .catch((error: unknown) => console.error("Room checkpoint could not be saved", error));
        if (wake === null) void context.storage.deleteAlarm();
        else void context.storage.setAlarm(wake);
      },
      // 自分で閉じた部屋は、ここで片付ける。
      () => {
        const closing = room;
        void discard();
        closing?.dispose();
      },
    );
  }

  async function discard() {
    generation++;
    room = undefined;
    await context.storage.deleteAlarm();
    await context.storage.delete(rules.key);
  }

  void context.blockConcurrencyWhile(async () => {
    const saved = await context.storage.get<Checkpoint>(rules.key);
    if (saved) bind(saved);
  });

  async function start(request: Request) {
    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return new Response("Invalid seed", { status: 400 });
    }
    const seed = rules.readSeed(input);
    if (!seed) return new Response("Invalid seed", { status: 400 });
    return context.blockConcurrencyWhile(async () => {
      room?.dispose();
      const checkpoint = rules.fromSeed(seed);
      bind(checkpoint);
      if (!room?.startFromCommon()) {
        room?.dispose();
        await discard();
        return new Response(null, { status: 409 });
      }
      await context.storage.put(rules.key, latest);
      return new Response(null, { status: 204 });
    });
  }

  return {
    async fetch(request: Request): Promise<WorkerResponse> {
      const path = new URL(request.url).pathname;
      if (path === "/start" && request.method === "POST") return start(request);
      if (path === "/reset" && request.method === "POST") {
        return context.blockConcurrencyWhile(async () => {
          room?.dispose();
          await discard();
          return new Response(null, { status: 204 });
        });
      }
      if (path === "/status" && request.method === "GET") {
        return new Response(JSON.stringify({ phase: room?.getPhase() ?? null }), {
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
      return upgradeRoomConnection<Reply>((send) => {
        if (room) return room.connect(send);
        send(rules.notFound);
        return { receive() {}, disconnect() {} };
      });
    },
    alarm() {
      return room?.resume();
    },
  };
}
