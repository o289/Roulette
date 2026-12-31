import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  WheelPhysics,
  type WheelPhysicsState,
} from "../../shared/games/common/wheel/wheel-physics.ts";
import type { RouletteVariant } from "../../shared/games/common/roulette.ts";

const VARIANTS: readonly RouletteVariant[] = ["european", "american", "jewelry"];
const SEEDS = [1, 2, 3, 4, 5].map((i) => i * 104729);
const FRAMES_PER_SECOND = 30;

type Spin = { label: string; frames: WheelPhysicsState[] };

async function spin(variant: RouletteVariant, seed: number): Promise<Spin> {
  const wheel = await WheelPhysics.create(variant);
  try {
    wheel.launch(seed);
    const frames = [wheel.state()];
    while (wheel.spinning) {
      wheel.advance(1 / FRAMES_PER_SECOND);
      frames.push(wheel.state());
    }
    return { label: `${variant} seed ${seed}`, frames };
  } finally {
    wheel.dispose();
  }
}

// 1回の回転の計算は重いので、全テストで同じ回転を使う。
const spins = Promise.all(VARIANTS.flatMap((variant) => SEEDS.map((seed) => spin(variant, seed))));

async function forEachSpin(check: (frames: WheelPhysicsState[], label: string) => void) {
  for (const { frames, label } of await spins) check(frames, label);
}

/** from秒からto秒までに、球が盤を回った数(1秒あたり)。 */
function turnsPerSecond(frames: WheelPhysicsState[], from: number, to: number) {
  let angle = 0;
  for (let i = from * FRAMES_PER_SECOND + 1; i <= to * FRAMES_PER_SECOND; i++) {
    const a = frames[i - 1].ball;
    const b = frames[i].ball;
    angle += Math.abs(Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z));
  }
  return angle / (2 * Math.PI) / (to - from);
}

test("発射から1秒後の球は、発射時の6割以上の速さで回っている", () =>
  forEachSpin((frames, label) => {
    const ratio = frames[FRAMES_PER_SECOND].ballSpeed / frames[0].ballSpeed;
    assert.ok(ratio >= 0.6, `${label}: ${ratio.toFixed(2)}`);
  }));

test("回り始めの2秒間は、球が1秒に0.8周以上回る", () =>
  forEachSpin((frames, label) => {
    const turns = turnsPerSecond(frames, 0, 2);
    assert.ok(turns >= 0.8, `${label}: ${turns.toFixed(2)}`);
  }));

test("10秒後の球の周回は、回り始めの半分以下まで遅くなる", () =>
  forEachSpin((frames, label) => {
    const ratio = turnsPerSecond(frames, 10, 12) / turnsPerSecond(frames, 0, 2);
    assert.ok(ratio <= 0.5, `${label}: ${ratio.toFixed(2)}`);
  }));

test("発射してから13秒以上22秒以内に、結果が出る", () =>
  forEachSpin((frames, label) => {
    const seconds = frames.at(-1)!.elapsed;
    assert.ok(seconds >= 13 && seconds <= 22, `${label}: ${seconds.toFixed(1)}s`);
  }));

test("どの盤でも、球はポケットに止まって出目が決まる", () =>
  forEachSpin((frames, label) => {
    const last = frames.at(-1)!;
    assert.ok(last.finished && last.result !== null, label);
  }));
