import { DEDICATED_ROOM_BINDINGS } from "../../../server/prod/dedicated-room-names.ts";
import { GrandSevenRoom } from "../../../server/prod/grand-seven-room-object.ts";
import { RouletteRoom } from "../../../server/prod/room-object.ts";
import { RouletteTableRoom } from "../../../server/prod/roulette-room-object.ts";
import { SplenderRouletteRoom } from "../../../server/prod/splender-room-object.ts";
import type { SplenderReply } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { RoomMessage, RoomRequest } from "../../../shared/protocol.ts";
import { isTableCommand, mergeState, toTarget, type Common, type Table } from "./roulette-view.ts";

type Listener = (event: { data: string }) => void;
type Socket = {
  sent: RoomMessage[];
  listeners: Record<string, Listener>;
  /** サーバー側の接続。 */
  server: { readyState: number };
  /** `standard` は `accept()`(休止できない)、`hibernatable` は `acceptWebSocket()` で受けた。 */
  accepted?: "standard" | "hibernatable";
  /** サーバーが閉じた時の番号。 */
  closedWith?: number;
};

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
        const socket = { sent: [], listeners: {} } as unknown as Socket;
        sockets.push(socket);
        let attachment: unknown = null;
        const server = {
          readyState: 1,
          accept() {
            socket.accepted = "standard";
          },
          // 閉じる返事が届かない端末もあるので、閉じかけのままにする。
          close(code?: number) {
            server.readyState = 2;
            socket.closedWith ??= code;
          },
          serializeAttachment: (value: unknown) => {
            attachment = structuredClone(value);
          },
          deserializeAttachment: () => structuredClone(attachment),
          send: (data: string) => socket.sent.push(JSON.parse(data)),
          addEventListener: (type: string, run: Listener) => {
            socket.listeners[type] = run;
          },
        };
        socket.server = server;
        this[1] = server;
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
 * `hibernate` で共通の部屋を休止させると、次の知らせで、保存と接続だけを引き継いで起き直す。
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
  /** 休止できる方法で受けた接続。閉じ終わったものは除く。 */
  const hibernatable = new Set<Socket>();
  /** 共通の部屋の接続。 */
  const commonSockets = new Set<Socket>();
  const context = {
    acceptWebSocket(server: Socket["server"]) {
      const socket = sockets.find((entry) => entry.server === server)!;
      socket.accepted = "hibernatable";
      hibernatable.add(socket);
    },
    getWebSockets: () => [...hibernatable].map((socket) => socket.server),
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
  /** 動いている共通の部屋。休止している間はない。 */
  let instance: RouletteRoom | undefined;
  async function boot() {
    instance = new RouletteRoom(context as never, env as never);
    await ready;
    return instance;
  }
  await boot();
  const awake = async () => instance ?? (await boot());
  /** 知らせを共通の部屋へ渡す。休止していれば、起こしてから渡す。 */
  const deliver = (run: (room: RouletteRoom) => void): void | Promise<void> =>
    instance ? run(instance) : boot().then(run);
  /** 接続の受け方に合わせて、Cloudflare と同じ入口へ知らせる。 */
  const message = (socket: Socket, data: unknown) =>
    deliver((room) => {
      if (socket.accepted === "hibernatable")
        void (room as unknown as Hibernating).webSocketMessage(socket.server, data);
      else socket.listeners.message?.({ data: data as string });
    });
  const closed = (socket: Socket) =>
    deliver((room) => {
      if (socket.accepted === "hibernatable")
        void (room as unknown as Hibernating).webSocketClose(socket.server, 1000, "", true);
      else socket.listeners.close?.({ data: "" });
    });
  const failed = (socket: Socket) =>
    deliver((room) => {
      if (socket.accepted === "hibernatable")
        void (room as unknown as Hibernating).webSocketError?.(socket.server, new Error("切断"));
      else socket.listeners.error?.({ data: "" });
    });
  /** 接続が切れて、接続の一覧から外れる。 */
  const drop = (socket: Socket) => {
    socket.server.readyState = 3;
    hibernatable.delete(socket);
    commonSockets.delete(socket);
  };

  async function connectSocket() {
    const room = await awake();
    await room.fetch({ url: `https://x/api/rooms/${name}/ws`, method: "GET" } as never);
    const socket = sockets.at(-1)!;
    commonSockets.add(socket);
    return socket;
  }

  async function connect(token?: string) {
    const socket = await connectSocket();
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
      /** 共通の部屋が、この接続を閉じた時の番号。 */
      get closedWith() {
        return socket.closedWith;
      },
      /** 通信が切れる。共通の部屋への知らせは、`close` か `error` を呼んだ時に届く。 */
      drop: () => drop(socket),
      /** 通信が失敗して、共通の部屋へ error の知らせだけが届く。close の知らせは届かない。 */
      error(): void | Promise<void> {
        drop(socket);
        return failed(socket);
      },
      /** 共通の部屋へ送る。休止している時は、終わるまで待つ。 */
      send(request: RoomRequest | Loose): void | Promise<void> {
        receive();
        const sent = request as { type: string; roundId?: number };
        const visible = (player.tableState ?? player.commonState)?.round.id;
        if (isTableCommand(sent)) {
          if (!player.table) return void player.sent.push({ type: "error", code: "rejected" });
          player.table.send(toTarget(sent, visible, player.tableState?.round.id));
          pull();
          return;
        }
        const delivered = message(
          socket,
          JSON.stringify(toTarget(sent, visible, player.commonState?.round.id)),
        );
        if (delivered) return delivered.then(receive);
        receive();
      },
      /**
       * 接続が切れて、共通の部屋へ close の知らせが届く。`listed` を渡すと、知らせを処理する間は、
       * 切れた接続がその `readyState` のまま、接続の一覧に残る。
       */
      close(listed?: 1 | 3): void | Promise<void> {
        if (listed === undefined) drop(socket);
        else socket.server.readyState = listed;
        const delivered = closed(socket);
        player.table?.close();
        closeTable(player);
        players.delete(player);
        if (delivered) return delivered.then(() => drop(socket));
        drop(socket);
      },
    };
    await message(socket, JSON.stringify({ type: "join", token }));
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
    /**
     * 参加しない接続。`send` は、受け取った内容をそのまま共通の部屋へ渡す。
     */
    async open() {
      const socket = await connectSocket();
      return {
        send: (data: unknown) => message(socket, data),
        get sent() {
          return socket.sent;
        },
        get closedWith() {
          return socket.closedWith;
        },
      };
    },
    /**
     * 共通の部屋を休止させ、メモリの内容を捨てる。
     * Cloudflare と同じく、`accept()` で受けた接続が残っていると休止できない。
     */
    hibernate() {
      const pinned = [...commonSockets].filter(
        (socket) => socket.accepted === "standard" && socket.server.readyState === 1,
      );
      if (pinned.length) throw new Error("休止できない方法で受けた接続が残っている");
      instance = undefined;
    },
    /** つながっている共通の部屋の接続の、受け方。 */
    acceptedAs: () =>
      [...commonSockets]
        .filter((socket) => socket.server.readyState === 1)
        .map((socket) => socket.accepted),
    /** ROULETTE の卓の保存と予約。 */
    table,
    splenderRequests,
    grandSevenRequests,
    tableRequests,
    lost,
    saved: () => data.get("room"),
    alarmAt: () => alarmAt,
    create: async (token: string) =>
      (await awake()).fetch({
        url: "https://x/create",
        method: "POST",
        text: async () => token,
      } as never),
    /** 予約の時刻が来ていれば、Cloudflare と同じように部屋と卓を起こす。 */
    async wake() {
      await table.wake();
      pull();
      if (alarmAt === null || alarmAt > Date.now()) return;
      alarmAt = null;
      await (await awake()).alarm();
      await ready;
    },
  };
}

/** 休止できる接続の知らせを受ける入口。 */
type Hibernating = {
  webSocketMessage(socket: object, data: unknown): unknown;
  webSocketClose(socket: object, code: number, reason: string, wasClean: boolean): unknown;
  webSocketError?(socket: object, error: unknown): unknown;
};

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
