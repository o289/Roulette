import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onTestFinished, test, vi } from "vite-plus/test";
import { DEDICATED_ROOM_BINDINGS } from "../../server/prod/dedicated-room-names.ts";
import * as entrance from "../../server/prod/worker.ts";
import { parseJsonc } from "../helpers/parse-jsonc.ts";

const ORIGIN = "https://pages.example";

test("本番の入口は、grand-seven の区分の接続を GRAND SEVEN の専用の部屋へ渡す", async () => {
  const calls: { binding: string; room: string }[] = [];
  const namespace = (binding: string) => ({
    idFromName: (name: string) => name,
    get: (room: string) => ({
      async fetch() {
        calls.push({ binding, room });
        return { status: 200 };
      },
    }),
  });
  const env = {
    PAGES_ORIGIN: ORIGIN,
    ROOMS: namespace("ROOMS"),
    SPLENDER_ROOMS: namespace("SPLENDER_ROOMS"),
    GRAND_SEVEN_ROOMS: namespace("GRAND_SEVEN_ROOMS"),
  };
  const request = {
    url: "https://api.example/api/rooms/ABC123/grand-seven/ws",
    method: "GET",
    headers: new Headers({ Upgrade: "websocket", Origin: ORIGIN }),
  };
  const response = await entrance.default.fetch(request as never, env as never);
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{ binding: "GRAND_SEVEN_ROOMS", room: "ABC123" }]);
});

test("本番の設定の保存クラスは、入口がすべて export し、migration にも書かれている", () => {
  const config = parseJsonc(readFileSync("server/prod/wrangler.jsonc", "utf8"));
  const classes: string[] = config.durable_objects.bindings.map(
    ({ class_name }: { class_name: string }) => class_name,
  );
  const migrated: string[] = config.migrations.flatMap(
    ({ new_sqlite_classes }: { new_sqlite_classes?: string[] }) => new_sqlite_classes ?? [],
  );
  assert.ok(classes.length > 0);
  for (const name of classes) {
    assert.equal(typeof (entrance as Record<string, unknown>)[name], "function", `export ${name}`);
    assert.ok(migrated.includes(name), `migration ${name}`);
  }
});

test("binding名の表の保存先は、すべて本番の設定の binding にある", () => {
  const config = parseJsonc(readFileSync("server/prod/wrangler.jsonc", "utf8"));
  const names = config.durable_objects.bindings.map(({ name }: { name: string }) => name);
  const bindings = Object.values(DEDICATED_ROOM_BINDINGS);
  assert.ok(bindings.length > 0);
  for (const binding of bindings) assert.ok(names.includes(binding), `binding ${binding}`);
});

test("GRAND SEVENの本番の部屋は、開始の内容で試合を始めて保存し、違う形は400で断る", async () => {
  // 時刻と予約は、仮のもので固定する。
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const Room = (entrance as Record<string, unknown>).GrandSevenRoom as new (
    context: unknown,
    env: unknown,
  ) => { fetch(request: unknown): Promise<Response> };
  assert.equal(typeof Room, "function", "export GrandSevenRoom");
  const data = new Map<string, unknown>();
  let alarmAt: number | null = null;
  let ready: Promise<unknown> = Promise.resolve();
  const room = new Room(
    {
      storage: {
        get: async (key: string) => data.get(key),
        put: async (key: string, value: unknown) => void data.set(key, structuredClone(value)),
        delete: async (key: string) => void data.delete(key),
        setAlarm: async (time: number) => {
          alarmAt = time;
        },
        deleteAlarm: async () => {
          alarmAt = null;
        },
      },
      blockConcurrencyWhile: (run: () => Promise<unknown>) => (ready = run()),
    },
    {},
  );
  await ready;
  const send = (path: string, method: string, body?: unknown) =>
    room.fetch({ url: `https://room.internal${path}`, method, json: async () => body });
  const seed = {
    host: "red",
    members: [{ owner: "red", token: "red-token" }],
    npcs: { blue: { number: 1, preference: "cautious", personality: "cautious" } },
    settings: { initialChips: 5_000, rounds: 7, turnSeconds: 30 },
  };

  for (const wrong of [
    null,
    { ...seed, host: "green" },
    { ...seed, members: [] },
    { ...seed, npcs: {} },
    { ...seed, settings: { ...seed.settings, rounds: 6 } },
  ])
    assert.equal((await send("/start", "POST", wrong)).status, 400, JSON.stringify(wrong));
  assert.equal(data.size, 0);
  assert.deepEqual(await (await send("/status", "GET")).json(), { phase: null });

  assert.equal((await send("/start", "POST", seed)).status, 204);
  assert.equal(data.size, 1);
  assert.ok(alarmAt);
  const { phase } = (await (await send("/status", "GET")).json()) as { phase: string };
  assert.ok(!["waiting", "finished", "invalid", null].includes(phase), phase);
  assert.equal((await send("/reset", "POST")).status, 204);
  assert.equal(data.size, 0);
});
