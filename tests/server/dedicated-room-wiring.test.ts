import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { dedicatedGameAt } from "../../server/core/casino-games/registry.ts";
import worker from "../../server/prod/worker.ts";
import { dedicatedSocketPath } from "../../shared/protocol.ts";

const ORIGIN = "https://pages.example";

/** まだない部品を読むテストだけが失敗するように、読み込み先は実行する時に渡す。 */
const load = (path: string) => import(/* @vite-ignore */ path);

type Call = {
  binding: string;
  room: string;
  path: string;
  method: string;
  body: unknown;
};

/** 本番の保存先の代わり。どの保存先の、どの部屋へ、何を頼んだかを記録する。 */
function fakeNamespace(binding: string, calls: Call[], phase = () => "finished", ok = () => true) {
  const stub = (room: string) => ({
    async fetch(input: string | { url: string; method: string }, init?: RequestInit) {
      const url = typeof input === "string" ? input : input.url;
      const method = init?.method ?? (typeof input === "string" ? "GET" : input.method);
      calls.push({ binding, room, path: new URL(url).pathname, method, body: init?.body });
      const status = ok() ? 200 : 500;
      return { ok: ok(), status, json: async () => ({ phase: phase() }) };
    },
  });
  return { idFromName: (name: string) => name, get: stub, getByName: stub };
}

/** 本番の入口へ、画面からの WebSocket の接続を1つ送る。 */
async function openSocket(path: string) {
  const calls: Call[] = [];
  const env = {
    PAGES_ORIGIN: ORIGIN,
    ROOMS: fakeNamespace("ROOMS", calls),
    SPLENDER_ROOMS: fakeNamespace("SPLENDER_ROOMS", calls),
  };
  const request = {
    url: `https://api.example${path}`,
    method: "GET",
    headers: new Headers({ Upgrade: "websocket", Origin: ORIGIN }),
  };
  const response = await worker.fetch(request as never, env as never);
  return { status: response.status, calls: calls.map(({ binding, room }) => ({ binding, room })) };
}

test("本番の入口は、splender の区分の接続を専用の部屋へ、区分のない接続を共通の部屋へ渡す", async () => {
  assert.deepEqual((await openSocket("/api/rooms/ABC123/splender/ws")).calls, [
    { binding: "SPLENDER_ROOMS", room: "ABC123" },
  ]);
  assert.deepEqual((await openSocket("/api/rooms/ABC123/ws")).calls, [
    { binding: "ROOMS", room: "ABC123" },
  ]);
});

test("本番の入口は、登録のない区分の接続を404で断る", async () => {
  for (const segment of ["unknown", "roulette", "splender-roulette"]) {
    const { status, calls } = await openSocket(`/api/rooms/ABC123/${segment}/ws`);
    assert.equal(status, 404, segment);
    assert.deepEqual(calls, [], segment);
  }
});

test("専用の部屋の接続先はゲームIDから決まり、SPLENDERは今のURLのまま", () => {
  assert.equal(dedicatedSocketPath("ABC123", "splender-roulette"), "/api/rooms/ABC123/splender/ws");
  // 区分の指定がないゲームは、ゲームIDのまま。
  assert.equal(dedicatedSocketPath("ABC123", "blackjack"), "/api/rooms/ABC123/blackjack/ws");
  assert.equal(dedicatedGameAt("splender"), "splender-roulette");
  assert.equal(dedicatedGameAt("splender-roulette"), undefined);
  // 専用の部屋を登録していないゲームは、引けない。
  assert.equal(dedicatedGameAt("blackjack"), undefined);
  assert.equal(dedicatedGameAt("blackjack", { blackjack: () => ({}) } as never), "blackjack");
});

const fakeScheduler = { now: () => 0, after: () => () => {}, every: () => () => {} };

type FakeRoom = {
  seed: unknown;
  scheduler: unknown;
  phase: string;
  log: string[];
};

/** 開発サーバーの登録表に足す、偽のゲーム。作った部屋を `made` に残す。 */
function fakeGame(made: FakeRoom[], startable = () => true) {
  return (seed: unknown, scheduler: unknown) => {
    const room: FakeRoom = { seed, scheduler, phase: "playing", log: [] };
    made.push(room);
    return {
      connect() {
        room.log.push("connect");
        return { receive() {}, disconnect() {} };
      },
      startFromCommon() {
        room.log.push("start");
        return startable();
      },
      getPhase: () => room.phase,
      dispose: () => void room.log.push("dispose"),
    };
  };
}

async function devRooms(table: Record<string, ReturnType<typeof fakeGame>>) {
  const { createDevDedicatedRooms } = await load("../../server/dev/dedicated-rooms.ts");
  return createDevDedicatedRooms(fakeScheduler, table);
}

test("登録表に足したゲームは、開発サーバーでそのIDの部屋を開始、接続、取りやめできる", async () => {
  const made: FakeRoom[] = [];
  let startable = true;
  const rooms = await devRooms({ "fake-game": fakeGame(made, () => startable) });
  const transport = rooms.bindings("ABC123")["fake-game"];
  const seed = { host: "red" };
  assert.equal(rooms.find("fake-game", "ABC123"), undefined);
  assert.equal(await transport.canReturn(), false);

  await transport.start(seed);
  assert.equal(made.length, 1);
  assert.equal(made[0]!.seed, seed);
  assert.equal(made[0]!.scheduler, fakeScheduler);
  assert.equal(rooms.find("fake-game", "XYZ789"), undefined);
  rooms.find("fake-game", "ABC123").connect(() => {});
  assert.deepEqual(made[0]!.log, ["start", "connect"]);

  // 共通の部屋へ戻れるのは、待機、終了、無効の時だけ。
  assert.equal(await transport.canReturn(), false);
  for (const phase of ["waiting", "finished", "invalid"]) {
    made[0]!.phase = phase;
    assert.equal(await transport.canReturn(), true, phase);
  }

  await transport.reset();
  assert.deepEqual(made[0]!.log, ["start", "connect", "dispose"]);
  assert.equal(rooms.find("fake-game", "ABC123"), undefined);

  // 開始できなかった部屋は、片付けて残さない。
  startable = false;
  await assert.rejects(async () => transport.start(seed));
  assert.deepEqual(made[1]!.log, ["start", "dispose"]);
  assert.equal(rooms.find("fake-game", "ABC123"), undefined);
});

test("開発サーバーは、共通の部屋が消える時に、その部屋の専用の部屋を全部片付ける", async () => {
  const made: FakeRoom[] = [];
  const rooms = await devRooms({ "fake-game": fakeGame(made), "other-game": fakeGame(made) });
  await rooms.bindings("ABC123")["fake-game"].start({});
  await rooms.bindings("ABC123")["other-game"].start({});
  await rooms.bindings("XYZ789")["fake-game"].start({});

  await rooms.discard("ABC123");
  assert.deepEqual(
    made.map((room) => room.log),
    [["start", "dispose"], ["start", "dispose"], ["start"]],
  );
  assert.equal(rooms.find("fake-game", "ABC123"), undefined);
  assert.equal(rooms.find("other-game", "ABC123"), undefined);
  assert.ok(rooms.find("fake-game", "XYZ789"));

  // サーバーを閉じる時は、残りの部屋も片付ける。
  await rooms.dispose();
  assert.deepEqual(made[2]!.log, ["start", "dispose"]);
});

test("登録表に足したゲームは、本番でそのIDの保存先へ開始、状況確認、取りやめを送る", async () => {
  const { dedicatedRoomBindings } = await load("../../server/prod/dedicated-room-binding.ts");
  const calls: Call[] = [];
  let phase = "playing";
  let ok = true;
  const env = {
    FAKE_ROOMS: fakeNamespace(
      "FAKE_ROOMS",
      calls,
      () => phase,
      () => ok,
    ),
  };
  const transport = dedicatedRoomBindings(env, "ABC123", { "fake-game": "FAKE_ROOMS" })[
    "fake-game"
  ];
  const seed = { host: "red" };

  await transport.start(seed);
  assert.equal(await transport.canReturn(), false);
  phase = "finished";
  assert.equal(await transport.canReturn(), true);
  await transport.reset();

  const to = { binding: "FAKE_ROOMS", room: "ABC123" };
  assert.deepEqual(calls, [
    { ...to, path: "/start", method: "POST", body: JSON.stringify(seed) },
    { ...to, path: "/status", method: "GET", body: undefined },
    { ...to, path: "/status", method: "GET", body: undefined },
    { ...to, path: "/reset", method: "POST", body: undefined },
  ]);

  // 専用の部屋が失敗を返したら、開始は失敗になる。
  ok = false;
  await assert.rejects(async () => transport.start(seed));
});

test("本番は、共通の部屋が消える時に、登録した専用の部屋の全部へ取りやめを送る", async () => {
  const { discardDedicatedRooms } = await load("../../server/prod/dedicated-room-binding.ts");
  const calls: Call[] = [];
  const broken = {
    getByName: () => ({ fetch: () => Promise.reject(new Error("unavailable")) }),
  };
  const env = {
    BROKEN_ROOMS: { ...broken, idFromName: (name: string) => name, get: broken.getByName },
    FAKE_ROOMS: fakeNamespace("FAKE_ROOMS", calls),
    OTHER_ROOMS: fakeNamespace("OTHER_ROOMS", calls),
  };
  // 1つが失敗しても、残りのゲームへは送る。
  await discardDedicatedRooms(env, "ABC123", {
    "broken-game": "BROKEN_ROOMS",
    "fake-game": "FAKE_ROOMS",
    "other-game": "OTHER_ROOMS",
  });
  await new Promise((resolve) => setImmediate(resolve));
  const reset = { room: "ABC123", path: "/reset", method: "POST", body: undefined };
  assert.deepEqual(calls, [
    { binding: "FAKE_ROOMS", ...reset },
    { binding: "OTHER_ROOMS", ...reset },
  ]);
});
