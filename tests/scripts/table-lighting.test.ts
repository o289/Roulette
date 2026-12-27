import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { addTableLights } from "../../src/games/roulette/scene/table-lighting.ts";

test("テーブルの照明は、環境光1つと、影を落とす主光と、補助光を、決まった色と強さと位置で足す", () => {
  const scene = new THREE.Scene();
  const { key, fill } = addTableLights(scene);
  const [ambient] = scene.children as THREE.HemisphereLight[];
  assert.deepEqual(scene.children, [ambient, key, fill]);
  assert.deepEqual(
    [ambient.color.getHex(), ambient.groundColor.getHex(), ambient.intensity],
    [0xf0e5ce, 0x16100b, 1.05],
  );
  assert.deepEqual(
    [key.color.getHex(), key.intensity, key.position.toArray()],
    [0xffdfaa, 2.4, [-2.6, 3.5, 1.8]],
  );
  assert.deepEqual([key.castShadow, key.shadow.mapSize.toArray()], [true, [2048, 2048]]);
  assert.deepEqual(
    [fill.color.getHex(), fill.intensity, fill.position.toArray()],
    [0x9fae9e, 0.75, [2.5, 2.2, -2]],
  );
});
