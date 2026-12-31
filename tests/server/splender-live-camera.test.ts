import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import {
  LIVE_CAMERA_PHASES,
  ownTurnView,
} from "../../src/games/splender-roulette/live-camera-phases.ts";
import { DEMO_PHASES } from "../../src/games/splender-roulette/table-camera.ts";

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

/** その場面で実際に映る視点。場面ごとの決まりがなければ、段階の既定の視点になる。 */
const shown = (phase: keyof typeof LIVE_CAMERA_PHASES, myTurn: boolean) =>
  ownTurnView(phase, myTurn) ?? DEMO_PHASES[LIVE_CAMERA_PHASES[phase]].focus;

test("他の人の手番でも、SPLENDERエリアの視点になる", () => {
  assert.equal(shown("choosing", false), "splender");
});

test("他の人が行動や貴族の選択をしても、SPLENDERエリアの視点のままになる", () => {
  for (const phase of [
    "takingGems",
    "buying",
    "reserving",
    "takingNoble",
    "choosingNoble",
  ] as const)
    assert.equal(shown(phase, false), "splender", phase);
});

test("自分の行動や貴族の選択では、行動する場所の視点になる", () => {
  assert.equal(shown("takingGems", true), "gems");
  assert.equal(shown("buying", true), "market");
  assert.equal(shown("reserving", true), "market");
  assert.equal(shown("takingNoble", true), "nobles");
  assert.equal(shown("choosingNoble", true), "nobles");
});

test("割引強化では、自分でも他の人でもSPLENDERエリアの視点になる", () => {
  assert.equal(shown("upgrading", true), "splender");
  assert.equal(shown("upgrading", false), "splender");
});

test("ラウンド間の待機では、卓全体に戻らずSPLENDERエリアの視点のままになる", () => {
  assert.equal(shown("betweenRounds", false), "splender");
});

test("NO MORE BETの間は、ベット盤の視点になる", () => {
  assert.equal(DEMO_PHASES[LIVE_CAMERA_PHASES.locked].focus, "board");
});

test("回転が始まると、ルーレットの視点になる", () => {
  assert.equal(DEMO_PHASES[LIVE_CAMERA_PHASES.spinning].focus, "wheel");
});
