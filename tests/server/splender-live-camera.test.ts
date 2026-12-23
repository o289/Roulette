import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LIVE_CAMERA_PHASES,
  ownTurnView,
} from "../../src/game/splender-roulette/live-camera-phases.ts";
import { DEMO_PHASES } from "../../src/game/splender-roulette/table-camera.ts";

test("ライブ対戦の各フェーズを既定カメラへ自動で割り当てる", () => {
  assert.equal(LIVE_CAMERA_PHASES.waiting, "waiting");
  assert.equal(LIVE_CAMERA_PHASES.betting, "betting");
  assert.equal(LIVE_CAMERA_PHASES.locked, "noMoreBet");
  assert.equal(LIVE_CAMERA_PHASES.spinning, "spinning");
  assert.equal(LIVE_CAMERA_PHASES.result, "result");
  assert.equal(LIVE_CAMERA_PHASES.payout, "payout");
  assert.equal(LIVE_CAMERA_PHASES.choosingNoble, "choosing");
  assert.equal(LIVE_CAMERA_PHASES.takingGems, "takingGems");
  assert.equal(LIVE_CAMERA_PHASES.buying, "buying");
  assert.equal(LIVE_CAMERA_PHASES.reserving, "reserving");
  assert.equal(LIVE_CAMERA_PHASES.takingNoble, "takingNoble");
  assert.equal(LIVE_CAMERA_PHASES.betweenRounds, "betweenRounds");
});

test("自分の手番になると、SPLENDERエリアの視点になる", () => {
  assert.equal(ownTurnView("choosing", true), "splender");
});

test("他の人の手番では、卓全体の視点のままになる", () => {
  assert.equal(ownTurnView("choosing", false), null);
});

test("NO MORE BETの間は、ベット盤の視点になる", () => {
  assert.equal(DEMO_PHASES[LIVE_CAMERA_PHASES.locked].focus, "board");
});

test("回転が始まると、ルーレットの視点になる", () => {
  assert.equal(DEMO_PHASES[LIVE_CAMERA_PHASES.spinning].focus, "wheel");
});
