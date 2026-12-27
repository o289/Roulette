import { RouletteRoom } from "../../../server/prod/room-object.ts";
import type { RoomMessage, RoomRequest } from "../../../shared/protocol.ts";

type Listener = (event: { data: string }) => void;
type Socket = { sent: RoomMessage[]; listeners: Record<string, Listener> };

// Workers にしかない WebSocket の組と応答を、送った内容を記録する代わりの物にする。
function installSockets(sockets: Socket[]) {
  Object.assign(globalThis, {
    Response: class {
      status: number;
      constructor(_body?: unknown, init?: { status?: number }) {
        this.status = init?.status ?? 200;
      }
    },
    WebSocketPair: class {
      0 = {};
      1;
      constructor() {
        const socket: Socket = { sent: [], listeners: {} };
        sockets.push(socket);
        this[1] = {
          readyState: 1,
          accept() {},
          close() {},
          send: (data: string) => socket.sent.push(JSON.parse(data)),
          addEventListener: (type: string, run: Listener) => {
            socket.listeners[type] = run;
          },
        };
      }
    },
  });
}

/** 本番の部屋を、保存・予約・通信を記録する代わりの物の上で動かす。時刻は Date.now。 */
export async function prodRoom({ name, saved }: { name: string; saved?: unknown }) {
  const sockets: Socket[] = [];
  installSockets(sockets);
  const data = new Map<string, unknown>(saved ? [["room", saved]] : []);
  const splenderRequests: string[] = [];
  let alarmAt: number | null = null;
  let ready: Promise<unknown> = Promise.resolve();
  const context = {
    id: { name },
    storage: {
      get: async (key: string) => data.get(key),
      put: async (key: string, value: unknown) => void data.set(key, value),
      setAlarm: async (time: number) => {
        alarmAt = time;
      },
      deleteAlarm: async () => {
        alarmAt = null;
      },
      deleteAll: async () => data.clear(),
    },
    blockConcurrencyWhile: (run: () => Promise<unknown>) => (ready = run()),
  };
  const env = {
    SPLENDER_ROOMS: {
      getByName: () => ({
        fetch: async (url: string) => {
          splenderRequests.push(new URL(url).pathname);
          return { ok: true, json: async () => ({ phase: "finished" }) };
        },
      }),
    },
  };
  const room = new RouletteRoom(context as never, env as never);
  await ready;

  async function connect(token?: string) {
    await room.fetch({ url: `https://x/api/rooms/${name}/ws`, method: "GET" } as never);
    const socket = sockets.at(-1)!;
    const send = (request: RoomRequest) =>
      socket.listeners.message?.({ data: JSON.stringify(request) });
    send({ type: "join", token });
    return { sent: socket.sent, send, close: () => socket.listeners.close?.({ data: "" }) };
  }

  return {
    connect,
    splenderRequests,
    saved: () => data.get("room"),
    create: (token: string) =>
      room.fetch({ url: "https://x/create", method: "POST", text: async () => token } as never),
    /** 予約の時刻が来ていれば、Cloudflare と同じように部屋を起こす。 */
    async wake() {
      if (alarmAt === null || alarmAt > Date.now()) return;
      alarmAt = null;
      await room.alarm();
      await ready;
    },
  };
}
