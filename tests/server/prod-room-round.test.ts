import assert from "node:assert/strict";
import { afterEach, beforeAll, beforeEach, test, vi } from "vite-plus/test";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import type { RoomMessage } from "../../shared/protocol.ts";
import type { ViewState as RoomSnapshot } from "./helpers/roulette-view.ts";
import { WheelPhysics } from "../../shared/games/common/wheel/wheel-physics.ts";
import { prodRoom } from "./helpers/prod-room.ts";

// ホイールの計算(WASM)の最初の読み込みは時間がかかるので、時計を偽物にする前に済ませる。
beforeAll(async () => (await WheelPhysics.create("european")).dispose(), 60_000);
// ホイールの計算は performance.now で時間を測るので、これも偽物にする。
beforeEach(
  () =>
    void vi.useFakeTimers({
      toFake: ["Date", "performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    }),
);
afterEach(() => void vi.useRealTimers());

type Room = Awaited<ReturnType<typeof prodRoom>>;
const TOKEN = "00000000-0000-4000-8000-000000000000";
const RED = "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36";

const latest = (sent: RoomMessage[]) =>
  ([...sent].reverse().find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;

/** 時間を進めながら、予約の時刻が来たら部屋を起こす。`done` になったら止める。 */
async function run(room: Room, done: () => boolean) {
  for (let step = 0; step < 2000 && !done(); step++) {
    await vi.advanceTimersByTimeAsync(100);
    // ホイールの準備(WASM)は本物の非同期なので、偽物にしていない setImmediate で待つ。
    await new Promise((resolve) => setImmediate(resolve));
    await room.wake();
  }
  assert.ok(done());
}

/** 2人の部屋で試合を始め、2人がBETを確定して受付を締める。 */
async function closedRound() {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  const guest = await room.connect();
  const settings = selectGameMode(undefined, SIMPLE);
  host.send({ type: "updateSelectedGameSettings", gameId: "roulette", roundId: 1, settings });
  host.send({ type: "startGame", roundId: 1 });
  await vi.advanceTimersByTimeAsync(0);
  // 開始で回の番号が進む。最低BET(250)を超える額を賭ける。
  const roundId = latest(host.sent).round.id;
  for (const player of [host, guest]) {
    player.send({ type: "place", roundId, betId: RED, values: [100, 100, 100] });
    player.send({ type: "confirmBet", roundId });
  }
  return { room, host, roundId };
}

test("本番の部屋は、受付の締め切りから回転、結果、精算、次の回まで、予約で進む", async () => {
  const { room, host, roundId } = await closedRound();
  const phases: string[] = [];
  await run(room, () => {
    const { phase, id } = latest(host.sent).round;
    if (phases.at(-1) !== phase) phases.push(phase);
    return id > roundId && phase === "open";
  });
  assert.deepEqual(
    phases.filter((phase) => ["closed", "spinning", "result", "settling", "open"].includes(phase)),
    ["closed", "spinning", "result", "settling", "open"],
  );
});

test("回転中に本番の部屋が起き直すと、やり直しになる", async () => {
  const { room, host } = await closedRound();
  await run(room, () => latest(host.sent).round.phase === "spinning");
  const restored = await prodRoom({
    name: "ABC123",
    saved: room.saved(),
    savedTable: room.table.saved(),
  });
  const again = await restored.connect(TOKEN);
  assert.equal(latest(again.sent).round.phase, "retry");
});

test("締め切り、結果、精算の途中で本番の部屋が起き直しても、予約で次の段階へ進む", async () => {
  const { room, host } = await closedRound();
  const cases = [
    { from: "closed", to: "spinning" },
    { from: "result", to: "settling" },
    { from: "settling", to: "open" },
  ];
  for (const { from, to } of cases) {
    await run(room, () => latest(host.sent).round.phase === from);
    // 起き直した部屋は、予約がなければ進まない。保存した内容は、元の部屋と分けて持つ。
    const restored = await prodRoom({
      name: "ABC123",
      saved: structuredClone(room.saved()),
      savedTable: structuredClone(room.table.saved()),
    });
    const again = await restored.connect(TOKEN);
    await run(restored, () => latest(again.sent).round.phase === to);
  }
});

test("BLUFFの回転中に本番の部屋が起き直すと、やり直さず続きから進む", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  const players = [host, await room.connect(), await room.connect()];
  const settings = selectGameMode(undefined, BLUFF);
  host.send({ type: "updateSelectedGameSettings", gameId: "roulette", roundId: 1, settings });
  host.send({ type: "startGame", roundId: 1 });
  await run(room, () => latest(host.sent).round.phase === "bluffRole");
  const alarmAt = room.table.alarmAt();
  assert.ok(alarmAt !== null && alarmAt > Date.now() && alarmAt <= Date.now() + 10_000);
  await run(room, () => latest(host.sent).round.phase === "open");
  const roundId = latest(host.sent).round.id;
  for (const player of players) {
    player.send({ type: "place", roundId, betId: RED, values: [100, 100, 100] });
    player.send({ type: "confirmBet", roundId });
  }
  await run(room, () => latest(host.sent).round.phase === "spinning");
  const restored = await prodRoom({
    name: "ABC123",
    saved: structuredClone(room.saved()),
    savedTable: structuredClone(room.table.saved()),
  });
  const again = await restored.connect(TOKEN);
  assert.equal(latest(again.sent).round.phase, "spinning");
  await run(restored, () => latest(again.sent).round.phase === "bluffDiscussion");
});

test("本番の部屋は、段階の期限を予約の時刻として保存する", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  await room.connect();
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    roundId: 1,
    settings: selectGameMode(undefined, SIMPLE),
  });
  host.send({ type: "startGame", roundId: 1 });
  await vi.advanceTimersByTimeAsync(0);
  const endsAt = latest(host.sent).deathmatch!.endsAt;
  assert.ok(endsAt);
  assert.equal(room.table.alarmAt(), endsAt);
});

test("本番の部屋は、順位の発表の期限を予約の時刻として保存する", async () => {
  const { room, host } = await closedRound();
  await run(room, () => latest(host.sent).round.phase === "presentation");
  const endsAt = latest(host.sent).deathmatch!.competition!.presentation!.endsAt;
  assert.equal(room.table.alarmAt(), endsAt);
});

test("本番の部屋は、SPLENDERの開始と戻る確認を、SPLENDERの部屋へ頼む", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  const guest = await room.connect();
  const roundId = () => latest(host.sent).round.id;
  const gameId = "splender-roulette";
  host.send({ type: "enterGame", roundId: roundId(), gameId, transitionId: 1 });
  await vi.advanceTimersByTimeAsync(0);
  host.send({ type: "gameReady", roundId: roundId(), transitionId: 1 });
  guest.send({ type: "gameReady", roundId: roundId(), transitionId: 1 });
  await vi.advanceTimersByTimeAsync(0);
  const settings = {
    initialCoins: 50000,
    target: 20,
    actionSeconds: 30,
    betSeconds: 60,
    npcPreferences: [],
  };
  host.send({ type: "updateSelectedGameSettings", roundId: roundId(), gameId, settings });
  host.send({ type: "startSelectedGame", roundId: roundId(), gameId });
  await vi.advanceTimersByTimeAsync(0);
  assert.ok(room.splenderRequests.includes("/start"));
  host.send({ type: "returnToFloor", roundId: roundId(), transitionId: 1 });
  await vi.advanceTimersByTimeAsync(0);
  // 対戦が終わっていれば、対戦データを消してフロアへ戻る。
  assert.deepEqual(room.splenderRequests, ["/start", "/status", "/reset"]);
  assert.equal(latest(host.sent).floor!.phase, "floor");
});
