import type { DurableObjectNamespace } from "@cloudflare/workers-types";
import { canReturnFromPhase, type DedicatedRoomTransport } from "../core/casino-games/game-room.ts";
import { DEDICATED_ROOM_BINDINGS } from "./dedicated-room-names.ts";

type BindingTable = Readonly<Record<string, string>>;

const namespace = (env: object, binding: string) =>
  (env as Record<string, DurableObjectNamespace>)[binding]!;

/** 共通の部屋から、同じ部屋番号の専用の部屋へ、開始、終了、状況の確認を頼む。 */
export function dedicatedRoomBindings(
  env: object,
  roomId: string | undefined,
  table: BindingTable = DEDICATED_ROOM_BINDINGS,
): Record<string, DedicatedRoomTransport<unknown>> {
  return Object.fromEntries(
    Object.entries(table).map(([gameId, binding]) => {
      const room = (id: string) => namespace(env, binding).getByName(id);
      const transport: DedicatedRoomTransport<unknown> = {
        start: async (seed) => {
          if (!roomId) throw new Error("Common room identifier is unavailable");
          const response = await room(roomId).fetch("https://room.internal/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(seed),
          });
          if (!response.ok) throw new Error("Dedicated room start failed");
        },
        reset: async () => {
          if (!roomId) return;
          const response = await room(roomId).fetch("https://room.internal/reset", {
            method: "POST",
          });
          if (!response.ok) throw new Error("Dedicated room reset failed");
        },
        canReturn: async () => {
          if (!roomId) return false;
          const response = await room(roomId).fetch("https://room.internal/status");
          if (!response.ok) return false;
          const value = (await response.json()) as { phase?: string };
          return canReturnFromPhase(value.phase);
        },
      };
      return [gameId, transport];
    }),
  );
}

/** 共通の部屋を消す時に、専用の部屋の対戦データも消す。失敗しても続ける。 */
export function discardDedicatedRooms(
  env: object,
  roomId: string,
  table: BindingTable = DEDICATED_ROOM_BINDINGS,
) {
  for (const binding of Object.values(table)) {
    void namespace(env, binding)
      .getByName(roomId)
      .fetch("https://room.internal/reset", { method: "POST" })
      .catch(() => {});
  }
}
