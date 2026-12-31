import { DEDICATED_ROOM_BINDINGS } from "../../../server/prod/dedicated-room-names.ts";
import { RouletteRoom } from "../../../server/prod/room-object.ts";
import { SplenderRouletteRoom } from "../../../server/prod/splender-room-object.ts";
import type { SplenderReply } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { RoomMessage, RoomRequest } from "../../../shared/protocol.ts";

type Listener = (event: { data: string }) => void;
type Socket = { sent: RoomMessage[]; listeners: Record<string, Listener> };

// Workers にしかない WebSocket の組と応答を、送った内容を記録する代わりの物にする。
function installSockets(sockets: Socket[]) {
  Object.assign(globalThis, {
    Response: class {
      status: number;
      body: unknown;
      constructor(body?: unknown, init?: { status?: number }) {
        this.body = body;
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
  // 部屋が消える時は、登録した全部の専用の部屋へ片付けが届く。記録するのは SPLENDER だけ。
  const env = Object.fromEntries(
    Object.values(DEDICATED_ROOM_BINDINGS).map((binding) => [
      binding,
      {
        getByName: () => ({
          fetch: async (url: string) => {
            if (binding === "SPLENDER_ROOMS") splenderRequests.push(new URL(url).pathname);
            return { ok: true, json: async () => ({ phase: "finished" }) };
          },
        }),
      },
    ]),
  );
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
    alarmAt: () => alarmAt,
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

/**
 * 本番のSPLENDERの専用卓を、保存・予約・通信を記録する代わりの物の上で動かす。時刻は Date.now。
 * `saved` を渡すと、その内容を保存していた卓が起き直した状態になる。
 */
export async function prodSplenderRoom(saved?: unknown) {
  const sockets: Socket[] = [];
  installSockets(sockets);
  const data = new Map<string, unknown>(saved ? [["splender-room", saved]] : []);
  let alarmAt: number | null = null;
  let ready: Promise<unknown> = Promise.resolve();
  const context = {
    storage: {
      get: async (key: string) => structuredClone(data.get(key)),
      // 本物の保存と同じように、頼んだ時と読む時に内容を写す。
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
  const room = new SplenderRouletteRoom(context as never);
  await ready;

  async function connect(token: string) {
    await room.fetch({ url: "https://x/ws", method: "GET" } as never);
    const socket = sockets.at(-1)!;
    socket.listeners.message?.({ data: JSON.stringify({ type: "join", name: "参加者", token }) });
    const sent = socket.sent as unknown as SplenderReply[];
    /** 最後に届いた状態に合わせて、命令を送る。 */
    const command = (value: object) => {
      const message = [...sent].reverse().find((reply) => reply.type === "state");
      if (message?.type !== "state") throw new Error("状態が届いていない");
      const { gameId, round, revision } = message.state;
      socket.listeners.message?.({
        data: JSON.stringify({ type: "command", gameId, round, revision, command: value }),
      });
    };
    return { sent, command };
  }

  return {
    connect,
    saved: () => data.get("splender-room"),
    alarmAt: () => alarmAt,
    start: (seed: unknown) =>
      room.fetch({ url: "https://x/start", method: "POST", json: async () => seed } as never),
    reset: () => room.fetch({ url: "https://x/reset", method: "POST" } as never),
    status: async () => {
      const response = await room.fetch({ url: "https://x/status", method: "GET" } as never);
      return JSON.parse((response as unknown as { body: string }).body) as { phase: string | null };
    },
    /** 予約の時刻が来ていれば、Cloudflare と同じように卓を起こす。 */
    async wake() {
      if (alarmAt === null || alarmAt > Date.now()) return;
      alarmAt = null;
      room.alarm();
    },
  };
}
