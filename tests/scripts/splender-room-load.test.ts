import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vite-plus/test";
import * as THREE from "three";
import { loadSplenderRoom } from "../../src/games/splender-roulette/splender-room.ts";

// GLB の読み込みだけを代わりにして、読み込んだ部屋の材質と光がどうなるかを確かめる。
const models = vi.hoisted(() => ({
  requested: [] as string[],
  scenes: [] as unknown[],
}));

vi.mock("three/addons/loaders/GLTFLoader.js", async () => {
  const { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial } = await import("three");
  return {
    GLTFLoader: class {
      loadAsync = async (url: string) => {
        models.requested.push(url);
        const scene = new Group();
        const geometry = new BoxGeometry();
        scene.add(new Mesh(geometry, new MeshBasicMaterial()));
        // 入れ子の形、材質を複数持つ形、同じ形を複数置くもの。
        const inner = new Group();
        inner.add(new Mesh(geometry, [new MeshBasicMaterial(), new MeshBasicMaterial()]));
        inner.add(new InstancedMesh(geometry, new MeshBasicMaterial(), 2));
        scene.add(inner);
        models.scenes.push(scene);
        return { scene };
      };
    },
  };
});

beforeEach(() => {
  models.requested.length = 0;
  models.scenes.length = 0;
});

const AREAS = ["day", "dusk", "night"] as const;

function lightsOf(root: THREE.Object3D) {
  const ambient: THREE.HemisphereLight[] = [];
  const table: THREE.SpotLight[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.HemisphereLight) ambient.push(object);
    if (object instanceof THREE.SpotLight) table.push(object);
  });
  assert.equal(ambient.length, 1, "全体の光が1つではない");
  assert.equal(table.length, 1, "卓の上の灯りが1つではない");
  return { ambient: ambient[0]!, table: table[0]! };
}

test("SPLENDERの部屋の読み込みは、すべての材質の色調の変換を止める", async () => {
  const room = await loadSplenderRoom();
  const materials: THREE.Material[] = [];
  (models.scenes[0] as THREE.Group).traverse((object) => {
    if (object instanceof THREE.Mesh) materials.push(...[object.material].flat());
  });
  assert.equal(materials.length, 4);
  assert.deepEqual(
    materials.map(({ toneMapped }) => toneMapped),
    [false, false, false, false],
  );
  room.dispose();
});

test("昼・夕暮れ・夜の部屋は、それぞれのファイルを読み、色調の変換を止める", async () => {
  for (const area of AREAS) {
    models.requested.length = 0;
    models.scenes.length = 0;
    const room = await loadSplenderRoom(area);
    assert.deepEqual(models.requested, [`/splender-roulette/room/${area}.glb`]);
    const model = models.scenes[0] as THREE.Group;
    assert.equal(model.parent, room.root, `${area}: 読み込んだ部屋が入っていない`);
    // モデルは卓に合わせた高さで作るので、読み込んだ後にずらさない。
    assert.deepEqual(model.position.toArray(), [0, 0, 0]);
    const mesh = model.children[0] as THREE.Mesh;
    assert.equal((mesh.material as THREE.Material).toneMapped, false, `${area}: 色調の変換`);
    room.dispose();
  }
});

test("部屋の光の色は3つの景色で違い、強さ・位置・影の設定は今の値のまま", async () => {
  const lamps: string[] = [];
  const skies: string[] = [];
  for (const area of AREAS) {
    const room = await loadSplenderRoom(area);
    const { ambient, table } = lightsOf(room.root);
    lamps.push(table.color.getHexString());
    skies.push(ambient.color.getHexString());

    assert.equal(ambient.intensity, 0.86);
    assert.equal(ambient.groundColor.getHexString(), "261a18", "下の色が変わっている");
    assert.equal(table.intensity, 33);
    assert.equal(table.distance, 9);
    assert.equal(table.angle, Math.PI * 0.31);
    assert.equal(table.penumbra, 0.58);
    assert.equal(table.decay, 2);
    const position = table.position.toArray().map((value) => value.toFixed(6));
    assert.deepEqual(position, ["0.000000", "2.880000", "0.250000"], "灯りの位置");
    assert.deepEqual(table.target.position.toArray(), [0, -0.12, 0.03], "灯りの向き先");
    assert.equal(table.target.parent, room.root);
    assert.equal(table.castShadow, true);
    assert.deepEqual(table.shadow.mapSize.toArray(), [1024, 1024]);
    assert.equal(table.shadow.camera.near, 0.55);
    assert.equal(table.shadow.camera.far, 7);
    assert.equal(table.shadow.bias, -0.00025);
    assert.equal(table.shadow.normalBias, 0.012);
    room.dispose();
  }
  assert.equal(new Set(lamps).size, 3, `卓の上の灯りの色が ${lamps.join(", ")}`);
  assert.equal(new Set(skies).size, 3, `全体の光の色が ${skies.join(", ")}`);
});
