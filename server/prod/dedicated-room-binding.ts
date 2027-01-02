import type { DurableObjectNamespace } from "@cloudflare/workers-types";
import {
  canReturnFromPhase,
  type DedicatedRoomTransport,
  type LeaveReply,
  type MatchStatus,
} from "../core/casino-games/game-room.ts";
import { DEDICATED_ROOM_BINDINGS } from "./dedicated-room-names.ts";

type BindingTable = Readonly<Record<string, string>>;

const namespace = (env: object, binding: string) =>
  (env as Record<string, DurableObjectNamespace>)[binding]!;

/** 共通の部屋から、同じ部屋番号の専用の部屋へ、開始、退出、中止、次の試合、終了、状況の確認を頼む。 */
export function dedicatedRoomBindings(
  env: object,
  roomId: string | undefined,
  table: BindingTable = DEDICATED_ROOM_BINDINGS,
): Record<string, DedicatedRoomTransport<unknown>> {
  return Object.fromEntries(
    Object.entries(table).map(([gameId, binding]) => {
      const room = (id: string) => namespace(env, binding).getByName(id);
      const request = (path: string, body?: unknown) => {
        if (!roomId) throw new Error("Common room identifier is unavailable");
        return room(roomId).fetch(`https://room.internal${path}`, {
          method: "POST",
          ...(body !== undefined && {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
        });
      };
      const readStatus = async () => {
        if (!roomId) throw new Error("Common room identifier is unavailable");
        const response = await room(roomId).fetch("https://room.internal/status");
        if (!response.ok) throw new Error("Dedicated room status failed");
        return (await response.json()) as MatchStatus;
      };
      const transport: DedicatedRoomTransport<unknown> = {
        start: async (seed) => {
          const response = await request("/start", seed);
          if (!response.ok) throw new Error("Dedicated room start failed");
        },
        reset: async () => {
          if (!roomId) return;
          const response = await request("/reset");
          if (!response.ok) throw new Error("Dedicated room reset failed");
        },
        canReturn: async () => {
          if (!roomId) return false;
          const response = await room(roomId).fetch("https://room.internal/status");
          if (!response.ok) return false;
          return canReturnFromPhase(((await response.json()) as MatchStatus).phase);
        },
        leave: async (owner, nextHost) => {
          const response = await request("/leave", { owner, nextHost });
          if (!response.ok) throw new Error("Dedicated room leave failed");
          return (await response.json()) as LeaveReply;
        },
        abort: async () => {
          const response = await request("/abort");
          if (!response.ok) throw new Error("Dedicated room abort failed");
          return ((await response.json()) as { aborted: boolean }).aborted;
        },
        next: async (seed) => {
          const response = await request("/next", seed);
          if (response.status === 409) return false;
          if (!response.ok) throw new Error("Dedicated room next match failed");
          return true;
        },
        status: readStatus,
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
