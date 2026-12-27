// SPLENDER ROULETTE の出目を、ROULETTE と同じ実時間の物理演算で出す(Issue #106 フェーズD)。
// 仮想時間で進めるので、実時間を待たない。出目を指定する手段はない(物理演算が決める)。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { BET_CLOSE_MS } from "../../shared/round-timing.ts";
import { JEWELRY_ORDER } from "../../shared/games/common/roulette.ts";
import {
  createMatch,
  commandMatch,
  expireMatch,
  restartSpin,
} from "../../server/core/games/splender-roulette/state.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import {
  createSplenderRoom,
  newSplenderRoomFromSeed,
  type SplenderRoomCheckpoint,
} from "../../server/core/games/splender-roulette/room.ts";
import {
  type SplenderPhase,
  type SplenderReply,
  type SplenderSeat,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

const random = () => 0.42;

function startRoom(
  checkpoint: SplenderRoomCheckpoint,
  scheduler: ReturnType<typeof createVirtualScheduler>,
) {
  const saves: Array<{ phase: SplenderPhase | undefined; wake: number | null }> = [];
  const room = createSplenderRoom(
    checkpoint,
    scheduler.scheduler,
    (data, wake) => saves.push({ phase: data.match?.phase, wake }),
    random,
    true,
  );
  return { room, saves };
}

function connect(room: ReturnType<typeof createSplenderRoom>, token: string) {
  const replies: SplenderReply[] = [];
  const connection = room.connect((reply) => replies.push(reply));
  connection.receive(JSON.stringify({ type: "join", name: "参加者", token }));
  const state = () => {
    const message = [...replies].reverse().find((reply) => reply.type === "state");
    assert.ok(message && message.type === "state");
    return message.state;
  };
  const command = (value: object) => {
    const current = state();
    connection.receive(
      JSON.stringify({
        type: "command",
        gameId: current.gameId,
        round: current.round,
        revision: current.revision,
        command: value,
      }),
    );
  };
  const wheelFrames = () => replies.filter((reply) => reply.type === "wheel");
  return { replies, state, command, wheelFrames };
}

const seed = () =>
  newSplenderRoomFromSeed({
    host: "red",
    members: [
      { id: "red", token: "red-token", name: "ホスト" },
      { id: "blue", token: "blue-token", name: "参加者" },
    ],
    settings: defaultSplenderSettings(),
  });

async function stepUntil(
  scheduler: ReturnType<typeof createVirtualScheduler>,
  done: () => boolean,
  limit = 6000,
) {
  let idle = 0;
  for (let count = 0; count < limit && !done(); count++) {
    if (await scheduler.step()) {
      idle = 0;
      continue;
    }
    // タイマーがない間は、物理演算の初期化(非同期)を、実時間で待つ。
    assert.ok(++idle < 500, `タイマーが現れなかった(仮想時間 ${scheduler.now()}ms)`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(done(), "制限の回数までに、条件を満たさなかった");
}

test("SPLENDER: BET → 確定 → 締め切り → 実時間の物理演算の回転 → 結果、が完走し、出目は卓にあるポケットになる", async () => {
  const scheduler = createVirtualScheduler();
  const { room } = startRoom(seed(), scheduler);
  assert.ok(room.startFromCommon());
  const red = connect(room, "red-token");
  const blue = connect(room, "blue-token");
  assert.equal(red.state().phase, "betting");

  red.command({ type: "place", betId: "straight:1", bet: { asset: "coin", values: [1000] } });
  red.command({ type: "confirmBet" });
  blue.command({ type: "confirmBet" });
  assert.equal(red.state().phase, "locked");

  await stepUntil(scheduler, () => red.state().phase === "spinning");
  const started = scheduler.now();
  await stepUntil(scheduler, () => red.state().phase === "result");
  const spinMs = scheduler.now() - started;

  const frames = red.wheelFrames();
  assert.ok(frames.length > 30, `回転のコマが少なすぎる: ${frames.length}`);
  const last = frames.at(-1);
  assert.ok(last && last.type === "wheel" && last.frame.finished);
  assert.ok(last.frame.result !== null && JEWELRY_ORDER.includes(last.frame.result as never));
  // 結果の公開状態の出目は、物理演算の最後のコマの結果と同じ。
  assert.equal(red.state().pocket, last.frame.result);
  assert.ok(spinMs > 3000, `回転が短すぎる(仮想時間 ${spinMs}ms)`);
  // 2人の参加者の両方に、同じコマが届く。
  assert.equal(blue.wheelFrames().length, frames.length);
  console.log(
    `[実時間の回転] 仮想時間 ${spinMs}ms、コマ ${frames.length}、出目 ${last.frame.result}`,
  );

  // 2ラウンド目も、回転する(結果の後の配当、行動、次のラウンドのBETを経て)。
  await stepUntil(scheduler, () => red.state().round === 2 && red.state().phase === "betting");
  red.command({ type: "place", betId: "straight:1", bet: { asset: "coin", values: [1000] } });
  red.command({ type: "confirmBet" });
  blue.command({ type: "confirmBet" });
  await stepUntil(scheduler, () => red.state().round === 2 && red.state().phase === "result");
  assert.ok(red.wheelFrames().length > frames.length);
  room.dispose();
});

test("SPLENDER: 回転中の状態から部屋を復元すると、BETを残して、回転をやり直す", async () => {
  const seats: SplenderSeat[] = [
    { id: "red", name: "ホスト", connected: true },
    { id: "blue", name: "参加者", connected: true },
  ];
  const checkpoint = seed();
  const match = createMatch("game-1", defaultSplenderSettings(), seats, 0, random, splenderNpc);
  assert(
    commandMatch(
      match,
      "red",
      { type: "place", betId: "straight:1", bet: { asset: "coin", values: [1000] } },
      100,
      random,
    ),
  );
  // 保存された状態は、回転中(`deadline` は null)。
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.phase, "locked");
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.phase, "spinning");
  assert.equal(match.deadline, null);
  const balance = structuredClone(match.players[0].balance);
  checkpoint.match = match;

  const scheduler = createVirtualScheduler();
  const { room, saves } = startRoom(checkpoint, scheduler);
  // 復元した直後に、BETを残して、`locked` へ戻り、`BET_CLOSE_MS` 後に回転へ進む。
  assert.equal(match.phase, "locked");
  assert.equal(match.deadline, scheduler.now() + BET_CLOSE_MS);
  assert.equal(match.players[0].bets.length, 1);
  assert.deepEqual(match.players[0].balance, balance);
  assert.equal(saves.at(-1)?.phase, "locked");

  await stepUntil(scheduler, () => match.phase === "spinning");
  await stepUntil(scheduler, () => match.phase === "result");
  assert.ok(match.pocket !== null);
  room.dispose();
});

test("SPLENDER: 回転のやり直し(restartSpin)は、回転中だけで、BETと保有を変えない", () => {
  const seats: SplenderSeat[] = [
    { id: "red", name: "ホスト", connected: true },
    { id: "blue", name: "参加者", connected: true },
  ];
  const match = createMatch("game-1", defaultSplenderSettings(), seats, 0, random, splenderNpc);
  assert.equal(restartSpin(match, 10), false); // BET受付中は、何もしない
  assert(
    commandMatch(
      match,
      "red",
      { type: "place", betId: "straight:1", bet: { asset: "coin", values: [1000] } },
      100,
      random,
    ),
  );
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.phase, "spinning");
  const revision = match.revision;
  const before = structuredClone(match.players.map(({ bets, balance }) => ({ bets, balance })));
  assert.equal(restartSpin(match, 5000), true);
  assert.equal(match.phase, "locked");
  assert.equal(match.deadline, 5000 + BET_CLOSE_MS);
  assert.equal(match.revision, revision + 1);
  assert.deepEqual(
    match.players.map(({ bets, balance }) => ({ bets, balance })),
    before,
  );
});
