// 開発パネルの SPLENDER ROULETTE 専用卓/専用室でも、本番と同じ物理演算でホイールを回す。
import assert from "node:assert/strict";
import test from "node:test";
import { createSplenderLabSpin } from "../../src/app/dev-lab/splender-lab-spin.ts";
import { createMatch, expireMatch } from "../../server/core/splender-roulette/state.ts";
import { splenderNpc } from "../../server/core/splender-roulette/npc.ts";
import { JEWELRY_ORDER } from "../../shared/roulette.ts";
import { defaultSplenderSettings } from "../../shared/splender-roulette.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

const random = () => 0.42;

/** 「次の段階へ進める」を押して、回転の段階まで進めた試合。 */
function spinningMatch(gameId: string) {
  const match = createMatch(
    gameId,
    defaultSplenderSettings(),
    [
      { id: "red", name: "あなた", connected: true },
      { id: "blue", name: "他のプレイヤー", connected: true, npc: "balanced" },
    ],
    0,
    random,
    splenderNpc,
  );
  while (match.phase !== "spinning")
    assert(expireMatch(match, match.deadline!, random, splenderNpc));
  return match;
}

type Frame = { gameId: string; round: number; state: { finished: boolean; result: unknown } };

function setup() {
  const scheduler = createVirtualScheduler();
  const frames: Frame[] = [];
  let settled = 0;
  const spin = createSplenderLabSpin(scheduler.scheduler, {
    frame: (frame: Frame) => frames.push(frame),
    settled: () => settled++,
  });
  return { scheduler, frames, spin, settled: () => settled };
}

async function stepUntil(
  scheduler: ReturnType<typeof createVirtualScheduler>,
  done: () => boolean,
) {
  let idle = 0;
  for (let count = 0; count < 6000 && !done(); count++) {
    if (await scheduler.step()) {
      idle = 0;
      continue;
    }
    // タイマーがない間は、物理演算の初期化(非同期)を、実時間で待つ。
    assert.ok(++idle < 500, "タイマーが現れなかった");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(done(), "制限の回数までに、条件を満たさなかった");
}

test("開発パネル: SPLENDERが回転の段階になると、ホイールのコマが卓へ送られる", async () => {
  const { scheduler, frames, spin } = setup();
  const match = spinningMatch("lab-1");
  spin.sync(match);
  spin.sync(match); // 画面の描き直しで何度呼ばれても、回転は1つ。
  await stepUntil(scheduler, () => frames.length > 30);
  assert.ok(frames.every(({ gameId, round }) => gameId === "lab-1" && round === match.round));
  assert.equal(scheduler.pending(), 1);
  spin.dispose();
});

test("開発パネル: SPLENDERの球が止まると、その出目で結果へ進む", async () => {
  const { scheduler, frames, spin, settled } = setup();
  const match = spinningMatch("lab-1");
  spin.sync(match);
  await stepUntil(scheduler, () => match.phase === "result");
  const last = frames.at(-1)!;
  assert.ok(last.state.finished);
  assert.ok(JEWELRY_ORDER.includes(last.state.result as never));
  assert.equal(match.pocket, last.state.result);
  assert.equal(settled(), 1);
  spin.dispose();
});

test("開発パネル: SPLENDERの回転中に最初からやり直すと、前の回転が止まる", async () => {
  const { scheduler, frames, spin, settled } = setup();
  const match = spinningMatch("lab-1");
  spin.sync(match);
  await stepUntil(scheduler, () => frames.length > 5);
  const next = createMatch(
    "lab-2",
    defaultSplenderSettings(),
    [
      { id: "red", name: "あなた", connected: true },
      { id: "blue", name: "他のプレイヤー", connected: true, npc: "balanced" },
    ],
    0,
    random,
    splenderNpc,
  );
  spin.sync(next);
  assert.equal(scheduler.pending(), 0);
  assert.equal(match.phase, "spinning");
  assert.equal(settled(), 0);
  spin.dispose();
});
