// ROULETTE の卓の本番の部屋(保存と設定)と、分ける前の保存の読み直し(#247)。
// `fixtures/pre-220/` は、分ける前のコード(develop b7977d0)の本番の部屋が保存した内容。
// `fixtures/pre-231/` は、額面が4種類だった頃(今の main)の保存。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { unpackCheckpoint } from "../../server/prod/checkpoint-pack.ts";
import { GrandSevenRoom } from "../../server/prod/grand-seven-room-object.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { parseJsonc } from "../helpers/parse-jsonc.ts";
import bettingFourValues from "./fixtures/pre-231/roulette-betting.json" with { type: "json" };
import finishedFourValues from "./fixtures/pre-231/roulette-finished.json" with { type: "json" };
import commonGrandSeven from "./fixtures/pre-220/common-grand-seven.json" with { type: "json" };
import commonSplender from "./fixtures/pre-220/common-splender-roulette.json" with { type: "json" };
import betting from "./fixtures/pre-220/roulette-betting.json" with { type: "json" };
import waiting from "./fixtures/pre-220/roulette-waiting.json" with { type: "json" };
import { grandSevenSeed } from "./helpers/grand-seven.ts";
import { prodRoom, prodRouletteTable, prodSplenderRoom } from "./helpers/prod-room.ts";

const NOW = Date.parse("2027-01-01T00:00:10Z");
const TOKEN = "00000000-0000-4000-8000-000000000000";
const BLUE_TOKEN = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // Workers の performance.now は Date.now と同じ起点なので、テストでもそろえる。
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rouletteSeed = {
  host: "red",
  members: [
    { owner: "red", token: TOKEN },
    { owner: "blue", token: BLUE_TOKEN },
  ],
  settings: selectGameMode(undefined, PRACTICE),
  replay: false,
};

const lastState = (sent: Record<string, unknown>[]) =>
  [...sent].reverse().find((reply) => reply.state)!.state as {
    bets: unknown[];
    round: { id: number };
  };

test("ROULETTEの卓の保存は、同じチップをまとめた形にし、読み直すと元に戻る", async () => {
  const table = await prodRouletteTable();
  assert.equal((await table.start(rouletteSeed)).status, 204);
  const player = await table.connect(TOKEN);
  player.send({
    type: "place",
    roundId: lastState(player.sent).round.id,
    betId: "straight:1",
    values: Array(30).fill(5),
  });
  await vi.advanceTimersByTimeAsync(0);
  const { bets } = lastState(player.sent);
  assert.equal(bets.length, 30);
  assert.match(JSON.stringify(table.saved()), /"\$run"/);
  const restored = await prodRouletteTable(structuredClone(table.saved()));
  const again = await restored.connect(TOKEN);
  assert.deepEqual(lastState(again.sent).bets, bets);
});

/** 本番の GRAND SEVEN の専用の部屋を、保存の失敗を起こせる代わりの物の上で動かす。 */
function grandSevenRoom() {
  const storage = { failing: false };
  let ready: Promise<unknown> = Promise.resolve();
  Object.assign(globalThis, {
    Response: class {
      status: number;
      constructor(_body?: unknown, init?: { status?: number }) {
        this.status = init?.status ?? 200;
      }
    },
  });
  const room = new GrandSevenRoom({
    storage: {
      get: async () => undefined,
      put: async () => {
        if (storage.failing) throw new Error("value too large");
      },
      setAlarm: async () => {},
      deleteAlarm: async () => {},
      delete: async () => {},
    },
    blockConcurrencyWhile: (run: () => Promise<unknown>) => (ready = run()),
  } as never);
  return {
    storage,
    async start(seed: unknown) {
      await ready;
      return room.fetch({
        url: "https://x/start",
        method: "POST",
        json: async () => seed,
      } as never);
    },
  };
}

const splenderSeed = () => ({
  host: "red",
  members: [
    { id: "red", token: TOKEN, name: "ホスト" },
    { id: "blue", token: BLUE_TOKEN, name: "参加者" },
  ],
  settings: defaultSplenderSettings(),
});

const games = [
  ["ROULETTE", () => prodRouletteTable(), () => rouletteSeed],
  ["SPLENDER", () => prodSplenderRoom(), splenderSeed],
  ["GRAND SEVEN", async () => grandSevenRoom(), () => grandSevenSeed()],
] as const;

for (const [name, open, seed] of games) {
  test(`開始の時の保存に失敗すると、専用の部屋の開始も失敗する(${name})`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const room = await open();
    room.storage.failing = true;
    const started = await Promise.resolve()
      .then(() => room.start(seed()))
      .then(
        (response) => (response as unknown as { status: number }).status === 204,
        () => false,
      );
    assert.equal(started, false);
  });
}

test("専用の部屋の保存に失敗すると、理由が記録に残る(ROULETTE)", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const table = await prodRouletteTable();
  await table.start(rouletteSeed);
  const player = await table.connect(TOKEN);
  table.storage.failing = true;
  player.send({
    type: "place",
    roundId: lastState(player.sent).round.id,
    betId: "straight:1",
    values: [5],
  });
  await vi.advanceTimersByTimeAsync(0);
  assert.ok(logged.mock.calls.some((entry) => entry.some((value) => value instanceof Error)));
});

test("専用の部屋の保存に失敗すると、理由が記録に残る(SPLENDER)", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const table = await prodSplenderRoom();
  await table.start(splenderSeed());
  table.storage.failing = true;
  await table.connect(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  assert.ok(logged.mock.calls.some((entry) => entry.some((value) => value instanceof Error)));
});

test("本番の設定は、ROULETTEの卓の結び付けと移行を足し、今までの移行を変えない", () => {
  const config = parseJsonc(
    readFileSync(new URL("../../server/prod/wrangler.jsonc", import.meta.url), "utf8"),
  ) as {
    durable_objects: { bindings: { name: string; class_name: string }[] };
    migrations: { tag: string; new_sqlite_classes: string[] }[];
  };
  const classes = Object.fromEntries(
    config.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
  );
  assert.equal(classes.ROOMS, "RouletteRoom");
  assert.equal(classes.ROULETTE_ROOMS, "RouletteTableRoom");
  assert.deepEqual(config.migrations.slice(0, 3), [
    { tag: "v1", new_sqlite_classes: ["RouletteRoom"] },
    { tag: "v2", new_sqlite_classes: ["SplenderRouletteRoom"] },
    { tag: "v3", new_sqlite_classes: ["GrandSevenRoom"] },
  ]);
  const added = config.migrations
    .slice(3)
    .filter((migration) => migration.new_sqlite_classes.includes("RouletteTableRoom"));
  assert.equal(added.length, 1);
  assert.equal(new Set(config.migrations.map(({ tag }) => tag)).size, config.migrations.length);
});

const latest = (sent: RoomMessage[]) =>
  ([...sent].reverse().find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;

type Saved = {
  state: {
    floor: { settings?: object };
    sessions: Record<string, string>;
    npcs?: object;
    room: { settings: object };
  };
};

for (const [name, fixture] of [
  ["BETの受付中", betting],
  ["額面が4種類の頃のBETの受付中", bettingFourValues],
  ["額面が4種類の頃の結果の画面", finishedFourValues],
  ["待機中", waiting],
] as const) {
  test(`公開前の形で保存した ROULETTE の試合中の部屋は、席、NPC、ルール設定を残して待機に戻り、始め直せる(${name})`, async () => {
    const saved = fixture as unknown as Saved;
    const room = await prodRoom({ name: "ABC123", saved: structuredClone(saved) });
    const host = await room.connect(TOKEN);
    const state = () => latest(host.sent);
    assert.equal(state().role, "host");
    assert.equal(state().floor?.phase, "floor");
    assert.ok(!state().floor?.started, "試合中の印が消える");
    // #246 より後の保存は、待機中に選んだ設定が floor にある。それより前は room にある。
    assert.deepEqual(
      state().floor?.settings,
      saved.state.floor.settings ?? saved.state.room.settings,
    );
    assert.deepEqual(Object.keys(state().npcs ?? {}), Object.keys(saved.state.npcs ?? {}));
    const guest = await room.connect(saved.state.sessions.blue);
    assert.equal(latest(guest.sent).owner, "blue", "同じ席に戻れる");
    await vi.advanceTimersByTimeAsync(0);
    const kept = (unpackCheckpoint(room.saved()) as { state: object }).state;
    assert.ok(!("ledger" in kept), "共通の部屋に、ROULETTE の項目が残る");

    host.send({ type: "startGame", roundId: state().round.id });
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(state().floor?.started, true);
    assert.equal((state() as unknown as { room: { phase: string } }).room.phase, "playing");
    assert.equal((await room.table.status()).phase, "playing");
  });
}

for (const [name, fixture] of [
  ["SPLENDER", commonSplender],
  ["GRAND SEVEN", commonGrandSeven],
] as const) {
  test(`公開前の形で保存した SPLENDER と GRAND SEVEN の試合中の共通の部屋は、同じ試合に戻れる(${name})`, async () => {
    const saved = fixture as unknown as Saved;
    const room = await prodRoom({ name: "ABC123", saved: structuredClone(saved) });
    const host = await room.connect(TOKEN);
    const { settings: _, ...floor } = latest(host.sent).floor!;
    const { settings: __, ...before } = saved.state.floor as { settings?: unknown };
    assert.deepEqual(floor, before);
    const guest = await room.connect(saved.state.sessions.blue);
    assert.equal(latest(guest.sent).owner, "blue");
    await vi.advanceTimersByTimeAsync(0);
    const kept = (unpackCheckpoint(room.saved()) as { state: object }).state;
    assert.ok(!("ledger" in kept), "ROULETTE の項目が残る");
  });
}
