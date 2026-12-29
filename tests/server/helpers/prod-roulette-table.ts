import { RouletteTableRoom } from "../../../server/prod/roulette-table-object.ts";
import type { RoomRequest } from "../../../shared/protocol.ts";
import { installSockets, type Socket } from "./prod-room.ts";

/**
 * 本番の ROULETTE の卓を、保存・予約・通信を記録する代わりの物の上で動かす。時刻は Date.now。
 * `saved` を渡すと、その内容を保存していた卓が起き直した状態になる。
 * 予約は起き直しても残るので、`alarm` で引き継ぐ。
 */
export async function prodRouletteTable(saved?: unknown, alarm: number | null = null) {
  const sockets: Socket[] = [];
  installSockets(sockets);
  const data = new Map<string, unknown>(saved ? [["roulette-table", saved]] : []);
  let alarmAt = alarm;
  let ready: Promise<unknown> = Promise.resolve();
  const context = {
    storage: {
      get: async (key: string) => structuredClone(data.get(key)),
      put: async (key: string, value: unknown) => void data.set(key, structuredClone(value)),
      setAlarm: async (time: number) => {
        alarmAt = time;
      },
      deleteAlarm: async () => {
        alarmAt = null;
      },
      delete: async (key: string) => void data.delete(key),
    },
    blockConcurrencyWhile: (run: () => Promise<unknown>) => (ready = run()),
  };
  const table = new RouletteTableRoom(context as never);
  await ready;

  async function connect(token: string) {
    await table.fetch({ url: "https://x/ws", method: "GET" } as never);
    const socket = sockets.at(-1)!;
    const send = (request: RoomRequest) =>
      socket.listeners.message?.({ data: JSON.stringify(request) });
    send({ type: "join", token });
    return { sent: socket.sent, send };
  }

  /** 時刻を問わずに、予約の処理を呼ぶ。 */
  async function ring() {
    // Cloudflare の予約は、1回起こすと消える。
    alarmAt = null;
    await table.alarm();
    await ready;
  }

  return {
    connect,
    ring,
    saved: () => data.get("roulette-table"),
    alarmAt: () => alarmAt,
    start: (seed: unknown) =>
      table.fetch({ url: "https://x/start", method: "POST", json: async () => seed } as never),
    reset: () => table.fetch({ url: "https://x/reset", method: "POST" } as never),
    status: async () => {
      const response = await table.fetch({ url: "https://x/status", method: "GET" } as never);
      return JSON.parse((response as unknown as { body: string }).body) as { phase: string | null };
    },
    /** 予約の時刻が来ていれば、Cloudflare と同じように卓を起こす。 */
    async wake() {
      if (alarmAt !== null && alarmAt <= Date.now()) await ring();
    },
  };
}
