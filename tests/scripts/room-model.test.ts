import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import * as THREE from "three";

// GLB の読み込みだけを代わりにして、読み込んだ部屋の材質がどうなるかを確かめる。
const models = vi.hoisted(() => ({
  requested: [] as string[],
  scene: null as unknown,
}));

vi.mock("three/addons/loaders/GLTFLoader.js", () => ({
  GLTFLoader: class {
    loadAsync = async (url: string) => {
      models.requested.push(url);
      return { scene: models.scene };
    };
  },
}));

const roomModel = () => import("../../src/games/common/scene/room-model.ts");

test("部屋の読み込みは、すべての材質の色調の変換を止める", async () => {
  const materials = Array.from({ length: 4 }, () => new THREE.MeshBasicMaterial());
  assert.ok(materials.every(({ toneMapped }) => toneMapped));
  const geometry = new THREE.BoxGeometry();
  const room = new THREE.Group();
  const inner = new THREE.Group();
  // 直下の形、入れ子の形、材質を複数持つ形、同じ形を複数置くもの。
  inner.add(new THREE.Mesh(geometry, [materials[1]!, materials[2]!]));
  inner.add(new THREE.InstancedMesh(geometry, materials[3], 2));
  room.add(new THREE.Mesh(geometry, materials[0]), inner);
  models.scene = room;

  const { loadRoomModel } = await roomModel();
  const loaded = await loadRoomModel("/test/room.glb");

  assert.deepEqual(models.requested, ["/test/room.glb"]);
  assert.equal(loaded, room, "読み込んだ部屋を返していない");
  assert.deepEqual(
    materials.map(({ toneMapped }) => toneMapped),
    [false, false, false, false],
  );
});

test("GRAND SEVEN の部屋の読み込みは、すべての材質の色調の変換を止める", async () => {
  const materials = Array.from({ length: 4 }, () => new THREE.MeshBasicMaterial());
  const geometry = new THREE.BoxGeometry();
  const room = new THREE.Group();
  const inner = new THREE.Group();
  // 直下の形、入れ子の形、材質を複数持つ形、同じ形を複数置くもの。
  inner.add(new THREE.Mesh(geometry, [materials[1]!, materials[2]!]));
  inner.add(new THREE.InstancedMesh(geometry, materials[3], 2));
  room.add(new THREE.Mesh(geometry, materials[0]), inner);
  models.scene = room;
  models.requested.length = 0;

  const { loadGrandSevenRoom } = await import("../../src/games/grand-seven/scene/room-scene.ts");
  const loaded = await loadGrandSevenRoom();

  assert.deepEqual(models.requested, ["/grand-seven/room.glb"]);
  assert.equal(loaded, room, "読み込んだ部屋を返していない");
  assert.deepEqual(
    materials.map(({ toneMapped }) => toneMapped),
    [false, false, false, false],
  );
});
