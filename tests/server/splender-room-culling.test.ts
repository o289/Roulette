import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { splenderPixelRatio } from "../../src/games/splender-roulette/room-visibility.ts";

test("卓全体へ移動中だけDPRを1.5に制限し、native DPRと停止後の上限を守る", () => {
  assert.equal(splenderPixelRatio(2, true), 1.5);
  assert.equal(splenderPixelRatio(2, false), 2);
  assert.equal(splenderPixelRatio(1, true), 1);
  assert.equal(splenderPixelRatio(1.25, false), 1.25);
});
