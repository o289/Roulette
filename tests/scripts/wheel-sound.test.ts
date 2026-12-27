import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  createTickCounter,
  rollingSoundSettings,
  writeRollingSamples,
} from "../../src/games/common/wheel/wheel-audio.ts";

const at = (turns: number) => ({
  x: Math.sin(turns * 2 * Math.PI) * 0.35,
  z: -Math.cos(turns * 2 * Math.PI) * 0.35,
});
/** 1秒に turnsPerSecond 周する球を、30fpsで seconds 秒だけ進めて、鳴った回数を数える。 */
function ticks(turnsPerSecond: number, seconds: number) {
  const counter = createTickCounter();
  let count = 0;
  for (let i = 0; i <= seconds * 30; i++) if (counter.push(at((turnsPerSecond * i) / 30))) count++;
  return count;
}
function seeded() {
  let s = 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 0x100000000;
}

test("球が盤を1周するたびに、接触音が8回鳴る", () => {
  const count = ticks(1, 4);
  assert.ok(count >= 31 && count <= 32, `${count}`);
});
test("球の速さが半分になると、同じ時間に鳴る接触音も半分になる", () => {
  const fast = ticks(1.2, 5),
    slow = ticks(0.6, 5);
  assert.ok(Math.abs(slow / fast - 0.5) < 0.05, `${slow}/${fast}`);
});
test("球が動いていないときは、接触音が鳴らない", () => assert.equal(ticks(0, 3), 0));
test("球の位置が急に飛んだときは、接触音が鳴らない", () => {
  const counter = createTickCounter();
  counter.push(at(0));
  assert.equal(counter.push(at(0.4)), false);
});
test("回り始めの音は、落ちる直前より1.5倍以上高い", () => {
  const ratio = rollingSoundSettings(3.2).playbackRate / rollingSoundSettings(0.75).playbackRate;
  assert.ok(ratio >= 1.5, ratio.toFixed(2));
});
test("回り始めの音は、落ちる直前より2倍以上大きい", () => {
  const ratio = rollingSoundSettings(3.2).gain / rollingSoundSettings(0.75).gain;
  assert.ok(ratio >= 2, ratio.toFixed(2));
});
test("繰り返し流す転がる音には、接触音を混ぜない", () => {
  const samples = writeRollingSamples(new Float32Array(48000 * 4), 48000, seeded());
  const peak = samples.reduce((m: number, v: number) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak < 0.12, peak.toFixed(3));
});
