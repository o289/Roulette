import type { DurableObjectNamespace } from "@cloudflare/workers-types";
import type { CasinoGameBindings } from "../core/casino-games/registry.ts";

/** 共通の部屋から、同じ部屋番号の SPLENDER の部屋へ、開始、終了、状況の確認を頼む。 */
export function splenderRoomBinding(
  rooms: DurableObjectNamespace,
  roomId: string | undefined,
): NonNullable<CasinoGameBindings["splender"]> {
  return {
    start: async (seed) => {
      if (!roomId) throw new Error("Common room identifier is unavailable");
      const response = await rooms.getByName(roomId).fetch("https://splender.internal/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(seed),
      });
      if (!response.ok) throw new Error("Splender match start failed");
    },
    reset: async () => {
      if (!roomId) return;
      const response = await rooms
        .getByName(roomId)
        .fetch("https://splender.internal/reset", { method: "POST" });
      if (!response.ok) throw new Error("Splender match reset failed");
    },
    canReturn: async () => {
      if (!roomId) return false;
      const response = await rooms.getByName(roomId).fetch("https://splender.internal/status");
      if (!response.ok) return false;
      const value = (await response.json()) as { phase?: string };
      return value.phase === "waiting" || value.phase === "finished" || value.phase === "invalid";
    },
  };
}

/** 共通の部屋を消す時に、SPLENDER の対戦データも消す。失敗しても続ける。 */
export function discardSplenderRoom(rooms: DurableObjectNamespace, roomId: string) {
  void rooms
    .getByName(roomId)
    .fetch("https://splender.internal/reset", { method: "POST" })
    .catch(() => {});
}
