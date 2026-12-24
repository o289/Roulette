import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// 開発環境(Vite)だけが用意する値を、テストでは固定の値に置き換える。
registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.endsWith("/roulette-model.ts")) return loaded;
    const source = String(loaded.source).replaceAll("import.meta.env.BASE_URL", '"/"');
    return { ...loaded, source };
  },
});
// ブラウザの外なので、3Dモデルの読み込みと「動きを減らす設定」は代わりのものを使う。
GLTFLoader.prototype.loadAsync = (async () => ({ scene: new THREE.Group() })) as never;
Object.assign(globalThis, { matchMedia: () => ({ matches: false }) });
const { DollyScene } = await import("../../src/game/scene/dolly-scene.ts");

const HOME = { x: 0.45, y: 0, z: -0.66 };
const NUMBER = { x: -0.2, y: 0, z: 0.05 };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const at = (dolly: InstanceType<typeof DollyScene>) => {
  const { x, y, z } = dolly.root.position;
  return { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)), z: Number(z.toFixed(3)) };
};

/** 動きが終わるまで、時間を進めながら描画の更新を呼ぶ。 */
async function play(dolly: InstanceType<typeof DollyScene>, motion: Promise<void>) {
  let done = false;
  void motion.then(() => (done = true));
  while (!done) {
    await tick();
    dolly.update(performance.now() + 100_000);
  }
}

test("出発点を指定したドリーは、使っていない間は隠れている", () => {
  assert.equal(new DollyScene(HOME).root.visible, false);
});

test("当選番号に置くとき、ドリーは出発点から現れて当選番号まで動く", async () => {
  const dolly = new DollyScene(HOME);
  const motion = dolly.place(NUMBER, 0, false, null);
  await tick();
  dolly.update(0);
  assert.equal(dolly.root.visible, true);
  assert.deepEqual(at(dolly), HOME);
  await play(dolly, motion);
  assert.deepEqual(at(dolly), NUMBER);
  assert.equal(dolly.root.visible, true);
});

test("ドリーを撤去すると、出発点へ戻ってから隠れる", async () => {
  const dolly = new DollyScene(HOME);
  await play(dolly, dolly.place(NUMBER, 0, false, null));
  await play(dolly, dolly.remove(0));
  assert.deepEqual(at(dolly), HOME);
  assert.equal(dolly.root.visible, false);
});

test("配当の演出が中断されると、ドリーは出発点に戻って隠れる", async () => {
  const dolly = new DollyScene(HOME);
  await play(dolly, dolly.place(NUMBER, 0, false, null));
  dolly.reset();
  assert.deepEqual(at(dolly), HOME);
  assert.equal(dolly.root.visible, false);
});

test("出発点を指定しないROULETTEのドリーは、盤の右の待機場所に見えたままになる", () => {
  const dolly = new DollyScene();
  assert.equal(dolly.root.visible, true);
  assert.deepEqual(at(dolly), { x: 1.133, y: 0, z: -0.114 });
});

test("SPLENDERのドリーの出発点は、ディーラートレイの奥で、カードの場所より左にある", () => {
  const layout = JSON.parse(
    readFileSync(
      new URL("../../src/game/splender-roulette/splender-table-layout.json", import.meta.url),
      "utf8",
    ),
  ) as {
    dolly?: { x: number; z: number };
    dealerTray: { z: number };
    outline: { halfDepth: number; marketStart: number };
  };
  assert.ok(layout.dolly, "出発点が設定されている");
  assert.ok(layout.dolly.z < layout.dealerTray.z - 0.135 / 2, "トレイより奥");
  assert.ok(layout.dolly.z > -layout.outline.halfDepth, "卓の上");
  assert.ok(layout.dolly.x < layout.outline.marketStart, "カードの場所より左");
});
