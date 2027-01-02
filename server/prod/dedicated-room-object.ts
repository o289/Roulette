import type {
  DurableObjectState,
  Request,
  Response as WorkerResponse,
} from "@cloudflare/workers-types";
import type { DedicatedRoom } from "../core/casino-games/game-room.ts";
import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import type { OutgoingMessage } from "../core/ports/connection.ts";
import { packCheckpoint, unpackCheckpoint } from "./checkpoint-pack.ts";
import { upgradeRoomConnection } from "./connection.ts";
import { saveCheckpoint } from "./save-checkpoint.ts";

declare const Response: typeof WorkerResponse;

/** 本番の専用の部屋が持つ、ゲームの部屋。起こされた時の再開が加わる。 */
type HostedRoom<Reply extends OutgoingMessage> = DedicatedRoom<Reply> & {
  resume(): void | Promise<void>;
};

type DedicatedRoomObjectRules<Checkpoint, Seed, Reply extends OutgoingMessage> = {
  /** 保存先の名前。 */
  key: string;
  create(
    checkpoint: Checkpoint,
    save: (data: Checkpoint, wake: number | null) => void,
  ): HostedRoom<Reply>;
  /** 共通の部屋から届いた開始の内容を確かめる。違う形なら null。 */
  readSeed(input: unknown): Seed | null;
  fromSeed(seed: Seed): Checkpoint;
  /** 続きから使えない古い形の保存か。そうなら、保存と予約を消して、開始前にする。 */
  outdated(checkpoint: Checkpoint): boolean;
  /** 開始していない部屋への接続に返す。 */
  notFound: Reply;
};

/**
 * ゲーム専用の部屋の、本番(Durable Object)の共通部分。
 * 保存の読み直しと書き込み、起こす時刻の予約、開始と取りやめ、接続と、
 * 共通の部屋からの退出、中止、次の試合の依頼を受け持つ。
 *
 * 使う部品:
 * - upgradeRoomConnection: WebSocket の接続を、部屋につなぐ
 */
export function createDedicatedRoomObject<Checkpoint, Seed, Reply extends OutgoingMessage>(
  context: DurableObjectState,
  rules: DedicatedRoomObjectRules<Checkpoint, Seed, Reply>,
) {
  let room: HostedRoom<Reply> | undefined;
  /** 最後に保存を頼まれた内容。 */
  let latest: Checkpoint;

  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  function bind(checkpoint: Checkpoint) {
    latest = checkpoint;
    room = rules.create(checkpoint, (data, wake) => {
      latest = data;
      void saveCheckpoint(context.storage, rules.key, data);
      if (wake === null) void context.storage.deleteAlarm();
      else void context.storage.setAlarm(wake);
    });
  }

  async function discard() {
    room = undefined;
    await context.storage.deleteAlarm();
    await context.storage.delete(rules.key);
  }

  void context.blockConcurrencyWhile(async () => {
    const saved = unpackCheckpoint(await context.storage.get(rules.key)) as Checkpoint | undefined;
    if (!saved) return;
    if (rules.outdated(saved)) await discard();
    else bind(saved);
  });

  async function readBody(request: Request): Promise<unknown> {
    try {
      return await request.json();
    } catch {
      return null;
    }
  }

  async function start(request: Request) {
    const seed = rules.readSeed(await readBody(request));
    if (!seed) return new Response("Invalid seed", { status: 400 });
    return context.blockConcurrencyWhile(async () => {
      room?.dispose();
      bind(rules.fromSeed(seed));
      if (!room?.startFromCommon()) {
        room?.dispose();
        await discard();
        return new Response(null, { status: 409 });
      }
      // 保存できなければ、起き直した時に続けられないので、始めない。
      try {
        await context.storage.put(rules.key, packCheckpoint(latest));
      } catch (error) {
        console.error("Room checkpoint could not be saved", error);
        room.dispose();
        await discard();
        return new Response(null, { status: 500 });
      }
      return new Response(null, { status: 204 });
    });
  }

  async function next(request: Request) {
    const seed = rules.readSeed(await readBody(request));
    if (!seed) return new Response("Invalid seed", { status: 400 });
    return context.blockConcurrencyWhile(async () => {
      const started = room?.next?.(seed as never);
      return new Response(null, { status: started ? 204 : 409 });
    });
  }

  async function leave(request: Request) {
    const body = (await readBody(request)) as { owner?: ChipOwner; nextHost?: ChipOwner } | null;
    if (!body?.owner) return new Response("Invalid request", { status: 400 });
    return json(room?.leave?.(body.owner, body.nextHost) ?? { allowed: true, keepRoom: false });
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
      if (path === "/next" && request.method === "POST") return next(request);
      if (path === "/leave" && request.method === "POST") return leave(request);
      if (path === "/abort" && request.method === "POST") {
        return json({ aborted: room?.abort?.() ?? true });
      }
      if (path === "/status" && request.method === "GET") {
        return json({ phase: room?.getPhase() ?? null, request: room?.getRequest?.() });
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
