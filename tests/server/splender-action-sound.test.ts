import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  actionSound,
  actionSoundParts,
  type ActionSound,
} from "../../src/games/splender-roulette/action-sound.ts";

const KINDS: readonly ActionSound[] = ["gem", "buy", "reserve", "upgrade"];

test("宝石の獲得・カードの購入・予約・割引強化に移った時は、それぞれの効果音になる", () => {
  assert.equal(actionSound("choosing", "takingGems"), "gem");
  assert.equal(actionSound("choosing", "buying"), "buy");
  assert.equal(actionSound("choosing", "reserving"), "reserve");
  assert.equal(actionSound("choosing", "upgrading"), "upgrade");
});

test("同じ行動の段階が続けて届いても、効果音は最初の1回だけ", () => {
  assert.equal(actionSound("choosing", "buying"), "buy");
  assert.equal(actionSound("buying", "buying"), null);
});

test("画面を開いた直後と再接続の直後は、行動の途中でも効果音を鳴らさない", () => {
  for (const phase of ["takingGems", "buying", "reserving", "upgrading"] as const)
    assert.equal(actionSound(null, phase), null);
});

test("手番の開始・貴族の獲得・無効な行動では、効果音を鳴らさない", () => {
  assert.equal(actionSound("payout", "choosing"), null);
  assert.equal(actionSound("buying", "takingNoble"), null);
  assert.equal(actionSound("choosing", "invalid"), null);
});

test("どの効果音も、行動が表示される1.25秒のうちに鳴り終わる", () => {
  for (const kind of KINDS) {
    const parts = actionSoundParts(kind);
    assert.ok(parts.length > 0, kind);
    for (const part of parts) assert.ok(part.at + part.length <= 1.25, kind);
  }
});

test("4つの行動の効果音は、それぞれ違う音になる", () => {
  assert.equal(new Set(KINDS.map((kind) => JSON.stringify(actionSoundParts(kind)))).size, 4);
});
