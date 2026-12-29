// 本番の ROULETTE の卓は、共通の部屋から開始の内容を受け取り、起き直しても試合を続ける。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, test, vi } from "vite-plus/test";
import worker from "../../server/prod/worker.ts";
import { WheelPhysics } from "../../shared/games/common/wheel/wheel-physics.ts";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { selectGameMode, type GameSettings } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { prodRouletteTable } from "./helpers/prod-roulette-table.ts";

// ホイールの計算(WASM)の最初の読み込みは時間がかかるので、時計を偽物にする前に済ませる。
beforeAll(async () => (await WheelPhysics.create("european")).dispose(), 60_000);
beforeEach(
  () =>
    void vi.useFakeTimers({
      toFake: ["Date", "performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    }),
);
afterEach(() => vi.useRealTimers());

const HOST = "00000000-0000-4000-8000-000000000001";
const GUEST = "00000000-0000-4000-8000-000000000002";
const RED = "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36";

const seed = (settings: GameSettings = selectGameMode(undefined, SIMPLE)) => ({
  host: "red",
  members: [
    { owner: "red", token: HOST },
    { owner: "blue", token: GUEST },
  ],
  settings,
});

type Table = Awaited<ReturnType<typeof prodRouletteTable>>;
type Player = Awaited<ReturnType<Table["connect"]>>;

const latest = (sent: RoomMessage[]) =>
  ([...sent].reverse().find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;
const phaseOf = (player: Player) => latest(player.sent).round.phase;

async function run(table: Table, done: () => boolean) {
  for (let step = 0; step < 2000 && !done(); step++) {
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => setImmediate(resolve));
    await table.wake();
  }
  assert.ok(done());
}

function bet(player: Player) {
  const roundId = latest(player.sent).round.id;
  player.send({ type: "place", roundId, betId: RED, values: [100, 100, 100] });
  player.send({ type: "confirmBet", roundId });
}

async function started(input = seed()) {
  const table = await prodRouletteTable();
  assert.equal((await table.start(input)).status, 204);
  return { table, host: await table.connect(HOST), guest: await table.connect(GUEST) };
}

test("ROULETTEの卓は、形の違う開始の内容を400で断り、何も保存しない", async () => {
  const table = await prodRouletteTable();
  for (const body of [
    null,
    { ...seed(), host: "green" },
    { ...seed(), members: [] },
    { ...seed(), members: [{ owner: "red" }] },
    { ...seed(), members: [null, ...seed().members] },
    { ...seed(), settings: { mode: "unknown" } },
  ])
    assert.equal((await table.start(body)).status, 400);
  assert.equal(table.saved(), undefined);
  assert.equal(table.alarmAt(), null);
});

test("ROULETTEの卓は、開始すると保存して受付の締切を予約し、取りやめると両方を消す", async () => {
  const table = await prodRouletteTable();
  assert.deepEqual(await table.status(), { phase: null });
  assert.equal((await table.start(seed())).status, 204);
  assert.deepEqual(await table.status(), { phase: "playing" });
  assert.ok(table.saved());
  assert.ok(table.alarmAt()! > Date.now());
  assert.equal((await table.reset()).status, 204);
  assert.deepEqual(await table.status(), { phase: null });
  assert.equal(table.saved(), undefined);
  assert.equal(table.alarmAt(), null);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  assert.equal(table.saved(), undefined);
});

test("ROULETTEの卓は、始められない内容には409を返し、何も残さない", async () => {
  const table = await prodRouletteTable();
  // BLUFF は3人からなので、2人では始められない。
  assert.equal((await table.start(seed(selectGameMode(undefined, BLUFF)))).status, 409);
  assert.equal(table.saved(), undefined);
  assert.equal(table.alarmAt(), null);
  assert.deepEqual(await table.status(), { phase: null });
});

test("受付の途中で起き直したROULETTEの卓は、同じ合言葉で席に戻れて、予約でBETを締め切る", async () => {
  const { table, host } = await started();
  const endsAt = latest(host.sent).deathmatch!.endsAt!;
  const restored = await prodRouletteTable(table.saved(), table.alarmAt());
  const back = await restored.connect(HOST);
  assert.equal(latest(back.sent).owner, "red");
  assert.equal(phaseOf(back), "open");
  assert.equal(latest((await restored.connect(GUEST)).sent).owner, "blue");
  vi.setSystemTime(endsAt);
  await restored.wake();
  assert.equal(phaseOf(back), "closed");
});

test("回転の途中で起き直したROULETTEの卓は、BETを残してやり直しになる", async () => {
  const { table, host, guest } = await started();
  bet(host);
  bet(guest);
  await run(table, () => phaseOf(host) === "spinning");
  const saved = table.saved();
  const bets = latest(host.sent).bets.length;
  assert.ok(bets > 0);
  vi.clearAllTimers();
  const restored = await prodRouletteTable(saved, table.alarmAt());
  const back = await restored.connect(HOST);
  assert.equal(phaseOf(back), "retry");
  assert.equal(latest(back.sent).bets.length, bets);
});

test("ROULETTEの卓は、回転の結果と精算を経て、次の回へ進む", async () => {
  const { table, host, guest } = await started();
  const first = latest(host.sent).round.id;
  bet(host);
  bet(guest);
  await run(table, () => phaseOf(host) === "settling");
  host.send({ type: "settlementDone", roundId: first });
  guest.send({ type: "settlementDone", roundId: first });
  await run(table, () => phaseOf(host) === "open");
  assert.equal(latest(host.sent).round.id, first + 1);
});

test("ROULETTEの卓は、ホストが退出すると、保存と予約を消す", async () => {
  const { table, host } = await started();
  host.send({ type: "leave" });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(table.saved(), undefined);
  assert.equal(table.alarmAt(), null);
  assert.deepEqual(await table.status(), { phase: null });
});

test("開始していないROULETTEの卓への接続には、not_found を返す", async () => {
  const table = await prodRouletteTable();
  const player = await table.connect(HOST);
  assert.deepEqual(player.sent, [{ type: "error", code: "not_found" }]);
});

test("本番の振り分けは、ROULETTEの卓の接続先を、卓へ渡す", async () => {
  const asked: string[] = [];
  const rooms = (kind: string) => ({
    idFromName: (name: string) => name,
    get: (name: string) => ({ fetch: async () => void asked.push(`${kind}:${name}`) }),
  });
  const headers = new Headers({ Origin: "https://pages.example", Upgrade: "websocket" });
  await worker.fetch(
    { url: "https://w.example/api/rooms/ABC123/roulette/ws", method: "GET", headers } as never,
    {
      PAGES_ORIGIN: "https://pages.example",
      ROOMS: rooms("common"),
      SPLENDER_ROOMS: rooms("splender"),
      ROULETTE_ROOMS: rooms("roulette"),
    } as never,
  );
  assert.deepEqual(asked, ["roulette:ABC123"]);
});

/** 予約の時刻を引き継いで、卓を起き直す。元の卓のタイマーは止める。 */
async function restore(table: Table) {
  const alarmAt = table.alarmAt();
  vi.clearAllTimers();
  const restored = await prodRouletteTable(table.saved(), alarmAt);
  const host = await restored.connect(HOST);
  assert.equal(restored.alarmAt(), alarmAt);
  return { table: restored, host };
}

/** 時計だけを予約の時刻へ進めて、卓を起こす。 */
async function wakeAtAlarm(table: Table) {
  const alarmAt = table.alarmAt();
  assert.ok(alarmAt !== null && alarmAt > Date.now(), "予約がない");
  vi.setSystemTime(alarmAt);
  await table.wake();
}

test("受付の後の各段階で起き直したROULETTEの卓は、予約の時刻で次の段階へ進む", async () => {
  const { table, host, guest } = await started();
  const first = latest(host.sent).round.id;
  bet(host);
  bet(guest);
  const steps = async (from: Table, before: string, after: string) => {
    const next = await restore(from);
    assert.equal(phaseOf(next.host), before);
    await wakeAtAlarm(next.table);
    assert.equal(phaseOf(next.host), after);
    return next;
  };
  const closed = await steps(table, "closed", "spinning");
  await run(closed.table, () => phaseOf(closed.host) === "result");
  const result = await steps(closed.table, "result", "settling");
  const settling = await steps(result.table, "settling", "presentation");
  const shown = await steps(settling.table, "presentation", "open");
  assert.equal(latest(shown.host.sent).round.id, first + 1);
});

test("開始した直後に誰もつながないまま起き直したROULETTEの卓も、予約でBETを締め切る", async () => {
  const table = await prodRouletteTable();
  await table.start(seed());
  const restored = await prodRouletteTable(table.saved(), table.alarmAt());
  vi.clearAllTimers();
  await wakeAtAlarm(restored);
  assert.equal(phaseOf(await restored.connect(HOST)), "closed");
});

test("回転が終わらないROULETTEの卓は、早く起こされても待ち、予約の時刻にやり直しになる", async () => {
  const { table, host, guest } = await started();
  bet(host);
  bet(guest);
  await run(table, () => phaseOf(host) === "spinning");
  await table.ring();
  assert.equal(phaseOf(host), "spinning");
  await wakeAtAlarm(table);
  assert.equal(phaseOf(host), "retry");
});

test("NPCを入れたBLUFFの卓は、回転中に起き直しても、やり直さず続きから進む", async () => {
  const table = await prodRouletteTable();
  const input = {
    ...seed(selectGameMode(undefined, BLUFF)),
    npcs: { green: { number: 1, preference: "balanced" } },
  };
  assert.equal((await table.start(input)).status, 204);
  const host = await table.connect(HOST);
  const guest = await table.connect(GUEST);
  await run(table, () => phaseOf(host) === "open");
  bet(host);
  bet(guest);
  await run(table, () => phaseOf(host) === "spinning");
  const restored = await restore(table);
  assert.equal(phaseOf(restored.host), "spinning");
  await run(restored.table, () => phaseOf(restored.host) === "bluffDiscussion");
});

test("ROULETTEの卓の保存は、同じチップをまとめた形にする", async () => {
  const { table, host } = await started();
  bet(host);
  await vi.advanceTimersByTimeAsync(0);
  assert.match(JSON.stringify(table.saved()), /"\$run"/);
});

test("本番の設定は、ROULETTEの卓の結び付けと移行を足し、今までの移行を変えない", () => {
  const config = readFileSync("server/prod/wrangler.jsonc", "utf8");
  assert.match(config, /\{ "name": "ROULETTE_ROOMS", "class_name": "RouletteTableRoom" \}/);
  assert.match(config, /\{ "tag": "v1", "new_sqlite_classes": \["RouletteRoom"\] \}/);
  assert.match(config, /\{ "tag": "v2", "new_sqlite_classes": \["SplenderRouletteRoom"\] \}/);
  assert.match(config, /\{ "tag": "v3", "new_sqlite_classes": \["RouletteTableRoom"\] \}/);
  assert.match(readFileSync("server/prod/worker.ts", "utf8"), /export \{[^}]*RouletteTableRoom/);
});

test("取りやめた卓の予約の処理が後から終わっても、保存は戻らない", async () => {
  const table = await prodRouletteTable();
  await table.start({
    ...seed(selectGameMode(undefined, BLUFF)),
    npcs: { green: { number: 1, preference: "balanced" } },
  });
  const host = await table.connect(HOST);
  const guest = await table.connect(GUEST);
  await run(table, () => phaseOf(host) === "open");
  bet(host);
  bet(guest);
  await run(table, () => phaseOf(host) === "spinning");
  const restored = await restore(table);
  // 予約の処理が回転の計算を待っている間に、取りやめる。
  vi.setSystemTime(restored.table.alarmAt()!);
  const ringing = restored.table.ring();
  await restored.table.reset();
  await ringing;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(restored.table.saved(), undefined);
  assert.equal(restored.table.alarmAt(), null);
});
