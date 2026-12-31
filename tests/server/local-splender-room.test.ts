// 開発パネルの SPLENDER ROULETTE は、本番と同じ部屋の処理を、ブラウザ内で動かす。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createLocalSplenderRoom } from "../../src/network/local-splender-room.ts";
import type { SplenderPhase } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

type Virtual = ReturnType<typeof createVirtualScheduler>;

async function stepUntil(virtual: Virtual, done: () => boolean) {
  let idle = 0;
  for (let count = 0; count < 20000 && !done(); count++) {
    if (await virtual.step()) {
      idle = 0;
      continue;
    }
    // タイマーがない間は、物理演算の初期化(非同期)を、実時間で待つ。
    assert.ok(++idle < 500, "タイマーが現れなかった");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(done(), "制限の回数までに、条件を満たさなかった");
}

/** 仮想時間を、指定した長さだけ進める。途中で期限が来たタイマーも実行される。 */
async function advance(virtual: Virtual, ms: number) {
  let reached = false;
  virtual.scheduler.after(ms, () => (reached = true));
  await stepUntil(virtual, () => reached);
}

function setup() {
  const virtual = createVirtualScheduler();
  const room = createLocalSplenderRoom(virtual.scheduler);
  const phases: SplenderPhase[] = [];
  const elapsed: number[] = [];
  const phase = () => room.view("red").phase;
  room.subscribe(() => {
    if (phases.at(-1) !== phase()) phases.push(phase());
  });
  room.subscribeWheel((frame) => elapsed.push(frame.frame.elapsed));
  return { virtual, room, phases, elapsed, phase };
}

// 誰もBETしないと回転しないので、1枚置いてから確定する。
const confirmBet = (room: ReturnType<typeof createLocalSplenderRoom>) => {
  const bet = { asset: "coin" as const, values: [1000 as const] };
  assert.equal(room.send("red", { type: "place", betId: "straight:1", bet }), true);
  assert.equal(room.send("red", { type: "confirmBet" }), true);
};

test("開発パネル: SPLENDERのBETを確定すると、2秒後に自動で回転が始まる", async () => {
  const { virtual, room, phase } = setup();
  confirmBet(room);
  assert.equal(phase(), "locked");
  await advance(virtual, 1999);
  assert.equal(phase(), "locked");
  await advance(virtual, 1);
  assert.equal(phase(), "spinning");
  room.dispose();
});

test("開発パネル: SPLENDERの球が止まると、結果発表と配当を経て、行動の選択まで自動で進む", async () => {
  const { virtual, room, phases, phase } = setup();
  confirmBet(room);
  await stepUntil(virtual, () => phase() === "choosing");
  assert.deepEqual(phases, ["betting", "locked", "spinning", "result", "payout", "choosing"]);
  room.dispose();
});

test("開発パネル: SPLENDERを最初からやり直すと、前の卓のタイマーと回転が止まる", async () => {
  const { virtual, room, elapsed, phase } = setup();
  confirmBet(room);
  await stepUntil(virtual, () => elapsed.length > 5);
  const before = room.view("red").gameId;
  room.restart();
  assert.notEqual(room.view("red").gameId, before);
  assert.equal(phase(), "betting");
  // 残るのは、新しい卓のBET受付の期限だけ。
  assert.equal(virtual.pending(), 1);
  room.dispose();
  assert.equal(virtual.pending(), 0);
});

test("開発パネル: SPLENDERの「試合を終了させる」で、試合の結果になる", () => {
  const { room, phase } = setup();
  room.finishMatch();
  assert.equal(phase(), "finished");
  assert.equal(room.view("red").ranks?.filter(({ rank }) => rank === 1).length, 1);
  room.dispose();
});

test("開発パネル: SPLENDERを一時停止すると、待ち時間が過ぎても段階が進まない", async () => {
  const { virtual, room, phase } = setup();
  confirmBet(room);
  room.pause();
  await advance(virtual, 60_000);
  assert.equal(phase(), "locked");
  room.dispose();
});

test("開発パネル: SPLENDERを再開すると、残りの時間から段階が進む", async () => {
  const { virtual, room, phase } = setup();
  confirmBet(room);
  await advance(virtual, 500);
  room.pause();
  await advance(virtual, 60_000);
  room.resume();
  await advance(virtual, 1499);
  assert.equal(phase(), "locked");
  await advance(virtual, 1);
  assert.equal(phase(), "spinning");
  room.dispose();
});

test("開発パネル: SPLENDERの回転中に一時停止すると、球が止まり、再開すると続きから回る", async () => {
  const { virtual, room, elapsed, phase } = setup();
  confirmBet(room);
  await stepUntil(virtual, () => elapsed.length > 10);
  room.pause();
  const count = elapsed.length;
  const last = elapsed.at(-1)!;
  await advance(virtual, 5000);
  assert.equal(elapsed.length, count);
  room.resume();
  await stepUntil(virtual, () => elapsed.length > count);
  assert.ok(elapsed[count] > last && elapsed[count] - last < 0.2, "止めた時間の分だけ飛んだ");
  assert.equal(phase(), "spinning");
  room.dispose();
});

test("開発パネル: SPLENDERの試合終了の時刻は、画面の時計(実際の時刻)で渡される", () => {
  const { room } = setup();
  room.finishMatch();
  const { finishedAt } = room.view("red");
  assert.ok(finishedAt !== undefined && Math.abs(Date.now() - finishedAt) < 5000);
  assert.equal(room.view("red").finishedAt, finishedAt);
  room.dispose();
});
