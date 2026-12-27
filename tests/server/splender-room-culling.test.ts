import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import { splenderPixelRatio } from "../../src/games/splender-roulette/room-visibility.ts";

test("ラウンジGLBはすべてのメッシュにベイク済み頂点色と非照明マテリアルを持つ", () => {
  const source = readFileSync(
    new URL("../../public/splender-roulette/room/lounge.glb", import.meta.url),
  );
  assert.equal(source.toString("ascii", 0, 4), "glTF");
  const gltf = JSON.parse(source.toString("utf8", 20, 20 + source.readUInt32LE(12))) as {
    meshes: { primitives: { attributes: { COLOR_0?: number }; material: number }[] }[];
    materials: { extensions?: Record<string, unknown> }[];
  };

  assert.ok(gltf.meshes.length);
  for (const { primitives } of gltf.meshes) {
    for (const { attributes, material } of primitives) {
      assert.equal(typeof attributes.COLOR_0, "number");
      assert.ok(gltf.materials[material]?.extensions?.KHR_materials_unlit);
    }
  }
});

test("卓全体へ移動中だけDPRを1.5に制限し、native DPRと停止後の上限を守る", () => {
  assert.equal(splenderPixelRatio(2, true), 1.5);
  assert.equal(splenderPixelRatio(2, false), 2);
  assert.equal(splenderPixelRatio(1, true), 1);
  assert.equal(splenderPixelRatio(1.25, false), 1.25);
});
