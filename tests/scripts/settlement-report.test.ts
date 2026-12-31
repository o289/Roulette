import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { settlementStep } from "../../src/games/roulette/presentation/settlement-report.ts";
import { payoutStatus } from "../../src/games/splender-roulette/payout-report.ts";

const screen = { hasScene: true, sceneFailed: false, hidden: false, presented: false };

test("ROULETTEで3D画面を作れなかった画面は、精算ですぐ完了を知らせる", () => {
  assert.equal(settlementStep({ ...screen, hasScene: false, sceneFailed: true }), "report");
});

test("SPLENDERで3D画面を作れなかった画面は、配当ですぐ完了を知らせる", () => {
  assert.equal(payoutStatus(false, "error"), "error");
});

test("3D画面の読み込み中は、完了を知らせない", () => {
  assert.equal(settlementStep({ ...screen, hasScene: false }), "wait");
  assert.equal(payoutStatus(false, "loading"), null);
  assert.equal(payoutStatus(true, "loading"), null);
});

test("裏のタブと演出済みの回は、演出せずにすぐ完了を知らせる", () => {
  assert.equal(settlementStep({ ...screen, hidden: true }), "report");
  assert.equal(settlementStep({ ...screen, presented: true }), "report");
  assert.equal(settlementStep(screen), "play");
  assert.equal(payoutStatus(true, "ready"), "ready");
});
