import type {
  DurableObjectNamespace,
  ExportedHandler,
  RateLimit,
  Response as WorkerResponse,
} from "@cloudflare/workers-types";
import { generateRoomId, ROOM_ID_ATTEMPTS } from "../core/room/room-id.ts";
import { ROOMS_PATH, isRoomId } from "../../shared/protocol.ts";
import { dedicatedGameAt } from "../core/casino-games/registry.ts";
import { DEDICATED_ROOM_BINDINGS } from "./dedicated-room-names.ts";

export { RouletteRoom } from "./room-object.ts";
export { RouletteTableRoom } from "./roulette-room-object.ts";
export { SplenderRouletteRoom } from "./splender-room-object.ts";
export { GrandSevenRoom } from "./grand-seven-room-object.ts";
// scaffold:game-room-exports
declare const Response: typeof WorkerResponse;

type DedicatedBinding = (typeof DEDICATED_ROOM_BINDINGS)[keyof typeof DEDICATED_ROOM_BINDINGS];

interface Env extends Record<DedicatedBinding, DurableObjectNamespace> {
  ROOMS: DurableObjectNamespace;
  PAGES_ORIGIN?: string;
  /** 部屋の作成回数の制限。数値は wrangler.jsonc。 */
  ROOM_CREATE_LIMIT: RateLimit;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    // 区分があれば専用の部屋、なければ共通の部屋への接続。
    const [, id, segment] = /^\/api\/rooms\/([^/]+)\/(?:([^/]+)\/)?ws$/.exec(path) ?? [];
    const game = segment === undefined ? undefined : dedicatedGameAt(segment);
    const isCreate =
      path === ROOMS_PATH && (request.method === "POST" || request.method === "OPTIONS");
    const roomId = segment === undefined || game ? id : undefined;
    if (!isCreate && (!roomId || !isRoomId(roomId)))
      return new Response("Not found", { status: 404 });
    if (
      !isCreate &&
      (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    ) {
      return new Response("WebSocket upgrade required", { status: 426 });
    }
    const origin = request.headers.get("Origin");
    if (!env.PAGES_ORIGIN || origin !== env.PAGES_ORIGIN)
      return new Response("Origin not allowed", { status: 403 });
    const cors = { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
    if (path === ROOMS_PATH && request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: { ...cors, "Access-Control-Allow-Methods": "POST" },
      });
    }
    if (path === ROOMS_PATH && request.method === "POST") {
      // 数は Cloudflare の拠点ごとの概数なので、上限を少し超えることがある。
      const { success } = await env.ROOM_CREATE_LIMIT.limit({
        key: request.headers.get("CF-Connecting-IP") ?? "unknown",
      });
      if (!success) return new Response("Too many rooms", { status: 429, headers: cors });
      const token = crypto.randomUUID();
      for (let attempt = 0; attempt < ROOM_ID_ATTEMPTS; attempt++) {
        const roomId = generateRoomId();
        const object = env.ROOMS.get(env.ROOMS.idFromName(roomId));
        const result = await object.fetch("https://room.internal/create", {
          method: "POST",
          body: token,
        });
        if (result.status === 409) continue;
        if (!result.ok) return new Response("Room creation failed", { status: 500, headers: cors });
        return new Response(JSON.stringify({ roomId, token }), {
          status: 201,
          headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
      return new Response("Room ID allocation failed", { status: 503, headers: cors });
    }
    const rooms = game ? env[DEDICATED_ROOM_BINDINGS[game]] : env.ROOMS;
    const object = rooms.get(rooms.idFromName(roomId!));
    return object.fetch(request);
  },
} satisfies ExportedHandler<Env>;
