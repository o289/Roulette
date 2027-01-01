// Issue #231: 公開前の形(額面1・10・100・1000)で保存した部屋の読み直し。
// `fixtures/pre-231/` は、公開前のコード(develop 5064108)の本番の部屋が保存した内容そのもの。
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { GrandSevenRoom } from "../../server/prod/grand-seven-room-object.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { prodRoom, prodSplenderRoom } from "./helpers/prod-room.ts";
import { grandSevenSeed } from "./helpers/grand-seven.ts";
import { unpackCheckpoint } from "../../server/prod/checkpoint-pack.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import commonGrandSeven from "./fixtures/pre-231/common-grand-seven.json" with { type: "json" };
import commonSplender from "./fixtures/pre-231/common-splender-roulette.json" with { type: "json" };
import grandSevenMatch from "./fixtures/pre-231/grand-seven-match.json" with { type: "json" };
import rouletteBetting from "./fixtures/pre-231/roulette-betting.json" with { type: "json" };
import rouletteBluff from "./fixtures/pre-231/roulette-bluff-discussion.json" with { type: "json" };
import rouletteBluffSpinning from "./fixtures/pre-231/roulette-bluff-spinning.json" with { type: "json" };
import rouletteFinished from "./fixtures/pre-231/roulette-finished.json" with { type: "json" };
import rouletteResult from "./fixtures/pre-231/roulette-result.json" with { type: "json" };
import rouletteSpinning from "./fixtures/pre-231/roulette-spinning.json" with { type: "json" };
import splenderNoMatch from "./fixtures/pre-231/splender-no-match.json" with { type: "json" };
import rouletteWaiting from "./fixtures/pre-231/roulette-waiting.json" with { type: "json" };
import splenderMatch from "./fixtures/pre-231/splender-match.json" with { type: "json" };

/** 保存を作った時刻の直後。 */
const NOW = Date.parse("2027-01-01T00:00:10Z");
const TOKEN = "00000000-0000-4000-8000-000000000000";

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

const latest = (sent: RoomMessage[]) =>
  ([...sent].reverse().find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;

const total = (held: object) =>
  Object.entries(held).reduce((sum, [value, count]) => sum + Number(value) * Number(count), 0);

async function reload(saved: unknown) {
  const room = await prodRoom({ name: "ABC123", saved: structuredClone(saved) });
  const host = await room.connect(TOKEN);
  return { room, host, state: () => latest(host.sent) };
}

for (const [name, saved] of [
  ["BETの受付中", rouletteBetting],
  ["BLUFF の議論中", rouletteBluff],
  ["回転中", rouletteSpinning],
  ["BLUFF の回転中", rouletteBluffSpinning],
  ["当選番号の表示中", rouletteResult],
  ["試合結果の表示中", rouletteFinished],
] as const) {
  test(`公開前の形で保存した ROULETTE の試合中の部屋を読み直すと、待機室に戻り、参加者の席が残り、もう一度始められる(前の段階のタイマーは動かない)(${name})`, async () => {
    const sessions = saved.state.sessions as Record<string, string>;
    // 保存の形は場面ごとに違うので、共通の形として読む。
    const { room, host, state } = await reload(saved as unknown);
    assert.equal(state().room?.phase, "waiting");
    assert.equal(state().round.phase, "open");
    assert.equal(state().role, "host");
    assert.equal(state().deathmatch, undefined);
    assert.deepEqual(state().bets, []);
    assert.deepEqual(Object.keys(state().npcs ?? {}), Object.keys(saved.state.npcs));
    const guest = await room.connect(sessions.blue);
    assert.equal(latest(guest.sent).owner, "blue", "同じ席に戻れる");

    // 前の段階の時刻が過ぎても、待機室のまま。
    for (let elapsed = 0; elapsed < 5 * 60_000; elapsed += 10_000) {
      await vi.advanceTimersByTimeAsync(10_000);
      await room.wake();
    }
    assert.equal(state().room?.phase, "waiting");
    assert.equal(state().round.phase, "open");
    const alarmAt = room.alarmAt();
    assert.ok(alarmAt !== null && alarmAt > Date.now() + 60 * 60_000, "部屋の期限の予約だけ");

    host.send({ type: "startGame", roundId: state().round.id });
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(state().room?.phase, "playing");
    // 初期資産は、新しい額面で配られる。
    assert.equal(total(state().held), 5_000);
    assert.deepEqual(
      Object.keys(state().held)
        .map(Number)
        .sort((a, b) => a - b),
      [2.5, 5, 10, 25, 100, 500, 1000],
    );
    assert.equal(state().held[2.5 as never], 0);
  });
}

test("公開前の形で保存した ROULETTE の待機中の部屋は、そのまま使えて、始められる", async () => {
  const { host, state } = await reload(rouletteWaiting);
  assert.equal(state().room?.phase, "waiting");
  assert.deepEqual(Object.keys(state().npcs ?? {}), Object.keys(rouletteWaiting.state.npcs));
  const seven = [2.5, 5, 10, 25, 100, 500, 1000];
  const values = (held: object) =>
    Object.keys(held)
      .map(Number)
      .sort((a, b) => a - b);
  assert.deepEqual(values(state().held), seven, "始める前の手持ち");
  host.send({ type: "startGame", roundId: state().round.id });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(state().room?.phase, "playing");
  assert.equal(total(state().held), 5_000);
});

test("公開前の形で保存した ROULETTE の待機中の部屋は、保存している手持ちも新しい形になる", async () => {
  const { room } = await reload(rouletteWaiting);
  await vi.advanceTimersByTimeAsync(0);
  const saved = unpackCheckpoint(room.saved()) as {
    state: { ledger: { wallets: Record<string, { held: object }> } };
  };
  for (const [owner, { held }] of Object.entries(saved.state.ledger.wallets))
    assert.deepEqual(
      Object.keys(held)
        .map(Number)
        .sort((a, b) => a - b),
      [2.5, 5, 10, 25, 100, 500, 1000],
      owner,
    );
});

test("試合のない SPLENDER の保存は、そのまま使う", async () => {
  const table = await prodSplenderRoom(structuredClone(splenderNoMatch));
  assert.deepEqual(table.saved(), splenderNoMatch, "保存は消えない");
  const player = await table.connect(TOKEN);
  assert.equal(player.sent[0]?.type, "joined");
});

for (const [name, gameId, saved] of [
  ["SPLENDER", "splender-roulette", commonSplender],
  ["GRAND SEVEN", "grand-seven", commonGrandSeven],
] as const) {
  test(`公開前の形で保存した SPLENDER と GRAND SEVEN の試合中の部屋を読み直すと、ホストが共通の部屋の待機室に戻り、もう一度始められる(${name} の共通の部屋)`, async () => {
    const sessions = saved.state.sessions as Record<string, string>;
    const { room, host, state } = await reload(saved);
    assert.equal(state().room?.phase, "waiting");
    assert.equal(state().floor?.phase, "floor");
    assert.ok(!state().floor?.started, "試合中の印が消える");
    assert.deepEqual(Object.keys(state().npcs ?? {}), Object.keys(saved.state.npcs));
    const guest = await room.connect(sessions.blue);
    assert.equal(latest(guest.sent).owner, "blue");

    const roundId = () => state().round.id;
    const transitionId = state().floor!.transitionId + 1;
    host.send({ type: "enterGame", roundId: roundId(), gameId, transitionId });
    host.send({ type: "gameReady", roundId: roundId(), transitionId });
    guest.send({ type: "gameReady", roundId: roundId(), transitionId });
    host.send({ type: "startSelectedGame", roundId: roundId(), gameId });
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(state().floor?.started, true);
    assert.equal(state().floor?.targetGameId, gameId);
  });
}

test("公開前の形で保存した SPLENDER と GRAND SEVEN の試合中の部屋を読み直すと、ホストが共通の部屋の待機室に戻り、もう一度始められる(SPLENDER の専用の部屋)", async () => {
  const table = await prodSplenderRoom(structuredClone(splenderMatch));
  assert.deepEqual(await table.status(), { phase: null });
  assert.equal(table.saved(), undefined, "古い保存は消える");
  assert.equal(table.alarmAt(), null, "古い予約は消える");
  const player = await table.connect(TOKEN);
  assert.deepEqual(player.sent, [{ type: "error", code: "not_found" }]);
  const seed = {
    host: "red",
    members: [
      { id: "red", token: TOKEN, name: "ホスト" },
      { id: "blue", token: "blue-token", name: "参加者" },
    ],
    settings: defaultSplenderSettings(),
  };
  assert.equal((await table.start(seed)).status, 204);
  assert.deepEqual(await table.status(), { phase: "betting" });
  // 新しい形の保存は、起き直しても続きから使える。
  const restored = await prodSplenderRoom(structuredClone(table.saved()));
  assert.deepEqual(await restored.status(), { phase: "betting" });
});

/** 本番の GRAND SEVEN の専用の部屋を、保存と予約の代わりの物の上で動かす。 */
async function prodGrandSeven(data: Map<string, unknown>, alarm: { at: number | null }) {
  let ready: Promise<unknown> = Promise.resolve();
  Object.assign(globalThis, {
    Response: class {
      status: number;
      body: unknown;
      constructor(body?: unknown, init?: { status?: number }) {
        this.body = body;
        this.status = init?.status ?? 200;
      }
    },
  });
  const room = new GrandSevenRoom({
    storage: {
      get: async (key: string) => structuredClone(data.get(key)),
      put: async (key: string, value: unknown) => void data.set(key, structuredClone(value)),
      setAlarm: async (time: number) => void (alarm.at = time),
      deleteAlarm: async () => void (alarm.at = null),
      delete: async (key: string) => void data.delete(key),
    },
    blockConcurrencyWhile: (run: () => Promise<unknown>) => (ready = run()),
  } as never);
  await ready;
  const call = (path: string, body?: unknown) =>
    room.fetch({
      url: `https://x${path}`,
      method: body ? "POST" : "GET",
      json: async () => body,
    } as never);
  return {
    start: (seed: unknown) => call("/start", seed),
    status: async () =>
      JSON.parse(((await call("/status")) as unknown as { body: string }).body) as {
        phase: string | null;
      },
  };
}

test("公開前の形で保存した SPLENDER と GRAND SEVEN の試合中の部屋を読み直すと、ホストが共通の部屋の待機室に戻り、もう一度始められる(GRAND SEVEN の専用の部屋)", async () => {
  const data = new Map<string, unknown>([["grand-seven-room", grandSevenMatch]]);
  const alarm: { at: number | null } = { at: NOW + 1_000 };
  const table = await prodGrandSeven(data, alarm);
  assert.deepEqual(await table.status(), { phase: null });
  assert.equal(data.size, 0, "古い保存は消える");
  assert.equal(alarm.at, null, "古い予約は消える");
  const seed = grandSevenSeed();
  assert.equal((await table.start(seed)).status, 204);
  const { phase } = await table.status();
  assert.ok(phase);
  // 新しい形の保存は、起き直しても続きから使える。
  const restored = await prodGrandSeven(data, alarm);
  assert.deepEqual(await restored.status(), { phase });
});
