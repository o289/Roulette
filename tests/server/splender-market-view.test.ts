import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as THREE from "three";
import {
  SPLENDER_TABLE_LAYOUT,
  SplenderTableCamera,
  type SplenderView,
} from "../../src/games/splender-roulette/table-camera.ts";
import { showsPlayerList } from "../../src/games/splender-roulette/splender-ui-model.ts";

const { market } = SPLENDER_TABLE_LAYOUT;
// 画面の大きさと、左右に重なる部品(左の手番表示・右の購入パネル)の端の位置(px)。
const SCREENS = [
  { width: 1920, height: 1080, left: 16, right: 1392 },
  { width: 1280, height: 720, left: 8, right: 916 },
];

function view(name: SplenderView, width: number, height: number) {
  const camera = new SplenderTableCamera();
  camera.resize(width / height, 0);
  camera.setFocus(name, 0, 0);
  camera.update(0);
  return camera.camera;
}

test("カード市場の視点は、全部のカードと山札がパネルに隠れずに映る", () => {
  // カードの枠の半分の大きさ。
  const halfWidth = 0.072;
  const halfLength = 0.097;
  for (const { width, height, left, right } of SCREENS) {
    const camera = view("market", width, height);
    for (const row of market.rows) {
      for (const x of [
        market.deckX - halfWidth,
        market.deckX + row.count * market.cardPitch + halfWidth,
      ]) {
        for (const z of [row.z - halfLength, row.z + halfLength]) {
          const point = new THREE.Vector3(x, 0, z).project(camera);
          const px = ((point.x + 1) / 2) * width;
          const py = ((1 - point.y) / 2) * height;
          assert.ok(px >= left && px <= right, `横の位置 ${px.toFixed(0)}px`);
          assert.ok(py >= 0 && py <= height, `縦の位置 ${py.toFixed(0)}px`);
        }
      }
    }
  }
});

test("カード市場の視点は、SPLENDERエリアの視点より大きく見える", () => {
  const size = (name: SplenderView) => {
    const camera = view(name, 1920, 1080) as THREE.OrthographicCamera;
    return camera.top - camera.bottom;
  };
  assert.ok(size("splender") / size("market") >= 1.35);
});

test("カード市場の視点では参加者の一覧を出さず、ほかの視点では出す", () => {
  assert.equal(showsPlayerList("market"), false);
  assert.equal(showsPlayerList("splender"), true);
  assert.equal(showsPlayerList("table"), true);
});
