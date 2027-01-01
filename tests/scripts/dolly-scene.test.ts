import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// ブラウザの外なので、3Dモデルの読み込みと「動きを減らす設定」は代わりのものを使う。
GLTFLoader.prototype.loadAsync = (async () => ({ scene: new THREE.Group() })) as never;
Object.assign(globalThis, { matchMedia: () => ({ matches: false }) });
const { DollyScene } = await import("../../src/games/common/scene/dolly-scene.ts");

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
      new URL("../../src/games/splender-roulette/splender-table-layout.json", import.meta.url),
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

/** 実際の dolly.glb を読み込んだドリーを置き、画面に出る材質を集める。 */
async function shownMaterials() {
  const file = readFileSync(new URL("../../public/table/dolly.glb", import.meta.url));
  const data = new Uint8Array(file).buffer;
  const stub = GLTFLoader.prototype.loadAsync;
  GLTFLoader.prototype.loadAsync = function (this: GLTFLoader) {
    return this.parseAsync(data, "");
  };
  let dolly: InstanceType<typeof DollyScene>;
  try {
    dolly = new DollyScene(HOME);
  } finally {
    GLTFLoader.prototype.loadAsync = stub;
  }
  await play(dolly, dolly.place(NUMBER, 0, false, null));
  const materials: THREE.Material[] = [];
  dolly.root.traverse((object) => {
    if (object instanceof THREE.Mesh) materials.push(...[object.material].flat());
  });
  assert.ok(materials.length > 0, "ドリーの3Dデータが読み込まれている");
  return materials;
}

test("ドリーの3Dデータは、透ける材質を使わない", async () => {
  for (const material of await shownMaterials()) {
    const { transmission = 0 } = material as THREE.MeshPhysicalMaterial;
    assert.equal(transmission, 0, `${material.name}: 光を通さない`);
    assert.equal(material.transparent, false, `${material.name}: 半透明にしない`);
    assert.equal(material.opacity, 1, `${material.name}: 不透明度は100%`);
  }
});

test("ドリーの3Dデータの材質は、金属である", async () => {
  for (const material of await shownMaterials()) {
    const { metalness } = material as THREE.MeshStandardMaterial;
    assert.equal(metalness, 1, `${material.name}: 金属`);
  }
});

test("ドリーの3Dデータの材質は、銀色である", async () => {
  for (const material of await shownMaterials()) {
    // 材質のない3Dデータは、名前のない白い金属で表示されるので、定義されていることも確かめる。
    assert.notEqual(material.name, "", "材質が3Dデータに定義されている");
    // 銀色は、色味がなく(R・G・Bがほぼ同じ)、明るい色とする。値は光の強さ(リニア色)。
    const { r, g, b } = (material as THREE.MeshStandardMaterial).color;
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 0.1, `${material.name}: 色味がない`);
    assert.ok(Math.min(r, g, b) >= 0.5, `${material.name}: 明るい`);
  }
});
