import { DEDICATED_ROOM_BINDINGS } from "../../../server/prod/dedicated-room-names.ts";
import { GrandSevenRoom } from "../../../server/prod/grand-seven-room-object.ts";
import { RouletteRoom } from "../../../server/prod/room-object.ts";
import { RouletteTableRoom } from "../../../server/prod/roulette-room-object.ts";
import { SplenderRouletteRoom } from "../../../server/prod/splender-room-object.ts";
import type { SplenderReply } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { RoomMessage, RoomRequest } from "../../../shared/protocol.ts";
import { isTableCommand, mergeState, toTarget, type Common, type Table } from "./roulette-view.ts";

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

/**
 * 本番の ROULETTE の卓を、保存・予約・通信を記録する代わりの物の上で動かす。時刻は Date.now。
 * `saved` を渡すと、その内容を保存していた卓が起き直した状態になる。
 */
export async function prodRouletteTable(saved?: unknown, sockets: Socket[] = []) {
  installSockets(sockets);
  const data = new Map<string, unknown>(saved ? [["roulette-room", saved]] : []);
  let alarmAt: number | null = null;
  let ready: Promise<unknown> = Promise.resolve();
  /** true にすると、保存が失敗する。 */
  const storage = { failing: false };
  const context = {
    storage: {
      get: async (key: string) => structuredClone(data.get(key)),
      put: async (key: string, value: unknown) => {
        if (storage.failing) throw new Error("value too large");
        data.set(key, structuredClone(value));
      },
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
  const room = new RouletteTableRoom(context as never);
  await ready;

  async function connect(token?: string) {
    await room.fetch({ url: "https://x/ws", method: "GET" } as never);
    const socket = sockets.at(-1)!;
    const send = (request: object) => socket.listeners.message?.({ data: JSON.stringify(request) });
    send({ type: "join", token });
    return {
      sent: socket.sent as unknown as Record<string, unknown>[],
      send,
      close: () => socket.listeners.close?.({ data: "" }),
    };
  }

  const call = (path: string, body?: unknown, method = "POST") =>
    room.fetch({ url: `https://x${path}`, method, json: async () => body } as never);

  return {
    connect,
    call,
    storage,
    saved: () => data.get("roulette-room"),
    alarmAt: () => alarmAt,
    start: (seed: unknown) => call("/start", seed),
    reset: () => call("/reset"),
    status: async () => {
      const response = await call("/status", undefined, "GET");
      return JSON.parse((response as unknown as { body: string }).body) as { phase: string | null };
    },
    /** 予約の時刻が来ていれば、Cloudflare と同じように卓を起こす。 */
    async wake() {
      if (alarmAt === null || alarmAt > Date.now()) return;
      alarmAt = null;
      room.alarm();
      await ready;
    },
  };
}

type ProdTable = Awaited<ReturnType<typeof prodRouletteTable>>;
type Connection = Awaited<ReturnType<ProdTable["connect"]>>;
type Loose = Record<string, unknown>;

type Player = {
  /** 共通の部屋と卓の知らせを、画面と同じように1つにまとめたもの。 */
  sent: RoomMessage[];
  token?: string;
  commonState?: Common;
  tableState?: Table;
  table?: Connection;
};

/**
 * 本番の部屋を、保存・予約・通信を記録する代わりの物の上で動かす。時刻は Date.now。
 * ROULETTE の卓も、同じ代わりの物の上で動かす。`savedTable` は、卓が保存していた内容。
 */
export async function prodRoom({
  name,
  saved,
  savedTable,
}: {
  name: string;
  saved?: unknown;
  savedTable?: unknown;
}) {
  const sockets: Socket[] = [];
  installSockets(sockets);
  const data = new Map<string, unknown>(saved ? [["room", saved]] : []);
  const splenderRequests: string[] = [];
  const grandSevenRequests: string[] = [];
  /** ROULETTE の卓への依頼の道順。 */
  const tableRequests: string[] = [];
  /** ここに道順を入れると、卓は依頼を処理するが、返事が共通の部屋に届かない。 */
  const lost = new Set<string>();
  const players = new Set<Player>();
  const table = await prodRouletteTable(savedTable, sockets);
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

  const merged = (player: Player) => mergeState(player.commonState!, player.tableState);

  /** 画面が卓につなぐのと同じように、同じ合言葉で卓につなぐ。 */
  async function openTable(player: Player) {
    if (player.table || !player.token) return;
    const connection = await table.connect(player.token);
    player.table = connection;
    let read = 0;
    const pull = () => {
      for (const reply of connection.sent.slice(read)) {
        read++;
        if (reply.state) player.tableState = reply.state as Table;
        if (reply.type === "joined") continue;
        if (reply.type === "state")
          player.sent.push({ ...reply, state: merged(player) } as unknown as RoomMessage);
        else player.sent.push(reply as unknown as RoomMessage);
      }
    };
    pulls.set(player, pull);
    pull();
  }

  function closeTable(player: Player) {
    pulls.delete(player);
    player.table = undefined;
    player.tableState = undefined;
  }

  const pulls = new Map<Player, () => void>();
  /** 卓から届いた分を、まとめた知らせの一覧へ移す。 */
  const pull = () => {
    for (const run of pulls.values()) run();
  };

  // ROULETTE の卓は本物、ほかの専用の部屋は、頼みを記録するだけの代わりの物にする。
  const env = Object.fromEntries(
    Object.values(DEDICATED_ROOM_BINDINGS).map((binding) => [
      binding,
      {
        getByName: () => ({
          fetch: async (url: string, init?: { method?: string; body?: string }) => {
            const path = new URL(url).pathname;
            if (binding !== "ROULETTE_ROOMS") {
              if (binding === "SPLENDER_ROOMS") splenderRequests.push(path);
              if (binding === "GRAND_SEVEN_ROOMS") grandSevenRequests.push(path);
              return { ok: true, status: 200, json: async () => ({ phase: "finished" }) };
            }
            tableRequests.push(path);
            if (path === "/reset") for (const player of players) closeTable(player);
            const response = (await table.call(
              path,
              init?.body && JSON.parse(init.body),
              init?.method ?? "GET",
            )) as unknown as { status: number; body?: string };
            const ok = response.status < 300;
            if (ok && path === "/start")
              for (const player of players) {
                closeTable(player);
                await openTable(player);
              }
            pull();
            if (lost.has(path)) throw new Error("返事が届かない");
            return { ok, status: response.status, json: async () => JSON.parse(response.body!) };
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
    const player: Player = { sent: [], token };
    let read = 0;
    const receive = () => {
      for (const message of socket.sent.slice(read)) {
        read++;
        const loose = message as unknown as Loose;
        if (loose.state) player.commonState = loose.state as Common;
        if (loose.type === "joined") player.token = loose.token as string;
        player.sent.push(
          (loose.state ? { ...loose, state: merged(player) } : loose) as unknown as RoomMessage,
        );
      }
    };
    // 画面と同じように、届いた順にまとめる。
    const view = {
      get sent() {
        pull();
        receive();
        return player.sent;
      },
      send(request: RoomRequest | Loose) {
        receive();
        const sent = request as { type: string; roundId?: number };
        const visible = (player.tableState ?? player.commonState)?.round.id;
        if (isTableCommand(sent)) {
          if (!player.table) return void player.sent.push({ type: "error", code: "rejected" });
          player.table.send(toTarget(sent, visible, player.tableState?.round.id));
          pull();
          return;
        }
        socket.listeners.message?.({
          data: JSON.stringify(toTarget(sent, visible, player.commonState?.round.id)),
        });
        receive();
      },
      close() {
        socket.listeners.close?.({ data: "" });
        player.table?.close();
        closeTable(player);
        players.delete(player);
      },
    };
    socket.listeners.message?.({ data: JSON.stringify({ type: "join", token }) });
    receive();
    if (player.commonState) {
      players.add(player);
      const floor = player.commonState.floor as { started?: boolean } | undefined;
      if (floor?.started) {
        await openTable(player);
        // 入室の返事にも、卓の状態を含める。
        const joined = player.sent.find((message) => message.type === "joined");
        if (joined?.type === "joined") joined.state = merged(player) as never;
      }
    }
    return view;
  }

  return {
    connect,
    /** ROULETTE の卓の保存と予約。 */
    table,
    splenderRequests,
    grandSevenRequests,
    tableRequests,
    lost,
    saved: () => data.get("room"),
    alarmAt: () => alarmAt,
    create: (token: string) =>
      room.fetch({ url: "https://x/create", method: "POST", text: async () => token } as never),
    /** 予約の時刻が来ていれば、Cloudflare と同じように部屋と卓を起こす。 */
    async wake() {
      await table.wake();
      pull();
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
  /** true にすると、保存が失敗する。 */
  const storage = { failing: false };
  const context = {
    storage: {
      get: async (key: string) => structuredClone(data.get(key)),
      // 本物の保存と同じように、頼んだ時と読む時に内容を写す。
      put: async (key: string, value: unknown) => {
        if (storage.failing) throw new Error("value too large");
        data.set(key, structuredClone(value));
      },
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
    storage,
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

/** 本番の GRAND SEVEN の専用の部屋を、保存の失敗を起こせる代わりの物の上で動かす。 */
export async function prodGrandSevenRoom() {
  const sockets: Socket[] = [];
  installSockets(sockets);
  const data = new Map<string, unknown>();
  let ready: Promise<unknown> = Promise.resolve();
  /** true にすると、保存が失敗する。 */
  const storage = { failing: false };
  const context = {
    storage: {
      get: async (key: string) => structuredClone(data.get(key)),
      put: async (key: string, value: unknown) => {
        if (storage.failing) throw new Error("value too large");
        data.set(key, structuredClone(value));
      },
      setAlarm: async () => {},
      deleteAlarm: async () => {},
      delete: async (key: string) => void data.delete(key),
    },
    blockConcurrencyWhile: (run: () => Promise<unknown>) => (ready = run()),
  };
  const room = new GrandSevenRoom(context as never);
  await ready;

  async function connect(token: string) {
    await room.fetch({ url: "https://x/ws", method: "GET" } as never);
    const socket = sockets.at(-1)!;
    socket.listeners.message?.({ data: JSON.stringify({ type: "join", name: "参加者", token }) });
    return { sent: socket.sent as unknown as Record<string, unknown>[] };
  }

  return {
    connect,
    storage,
    start: (seed: unknown) =>
      room.fetch({ url: "https://x/start", method: "POST", json: async () => seed } as never),
    status: async () => {
      const response = await room.fetch({ url: "https://x/status", method: "GET" } as never);
      return JSON.parse((response as unknown as { body: string }).body) as object;
    },
  };
}
