import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as THREE from "three";
import wheelGeometry from "../../shared/games/common/wheel/wheel-geometry.json" with { type: "json" };
import { loadShapes, meshesOf, trianglesOf } from "../helpers/glb.ts";

// 描く形(GLB)と、ボールがぶつかる形(wheel-geometry.json)の一致を確かめる。
// 宝石の盤の1.16倍は画面の側で掛けるので、GLB は3つとも寸法の値のままと比べる。
const FILES = ["roulette-wheel.glb", "roulette-wheel-american.glb", "roulette-wheel-jewelry.glb"];
const TAU = Math.PI * 2;

/** 中心から `radius`、角度 `angle`(物理と同じ向き)の所の、上から見える面の高さ。 */
function heightAt(part: THREE.Object3D, radius: number, angle: number) {
  const ray = new THREE.Raycaster(
    new THREE.Vector3(Math.sin(angle) * radius, 1, -Math.cos(angle) * radius),
    new THREE.Vector3(0, -1, 0),
  );
  const hit = ray.intersectObjects(meshesOf(part), false)[0];
  assert.ok(hit, `半径${radius.toFixed(4)} 角度${angle.toFixed(3)} に面がない`);
  return hit.point.y;
}

const near = (actual: number, expected: number, error: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= error, `${label} が ${actual}(期待値 ${expected})`);

test("3つのGLBの形が、寸法の値と合う", async () => {
  const { outerRadius, track, cone, deflectors } = wheelGeometry;
  for (const file of FILES) {
    const scene = await loadShapes(`../../public/roulette/${file}`);
    // 面の裏表によらず、いちばん上の面を測る。
    for (const mesh of meshesOf(scene))
      mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const fixed = scene.getObjectByName("WheelFixed");
    const rotor = scene.getObjectByName("WheelRotor");
    assert.ok(fixed && rotor, `${file}: WheelFixed か WheelRotor がない`);

    // 外径。
    const radius = meshesOf(scene)
      .flatMap(trianglesOf)
      .flat()
      .reduce((max, p) => Math.max(max, Math.hypot(p.x, p.z)), 0);
    near(radius, outerRadius, 0.0005, `${file} の外側の半径`);

    // 固定側の斜面。点の間の中央を、放射状の線とピンがない角度で測る。
    for (let i = 0; i < track.length - 1; i++) {
      const [r0, h0] = track[i]!;
      const [r1, h1] = track[i + 1]!;
      near(
        heightAt(fixed, (r0! + r1!) / 2, (5 * TAU) / 192),
        (h0! + h1!) / 2,
        0.0008,
        `${file} の半径${((r0! + r1!) / 2).toFixed(4)}の斜面の高さ`,
      );
    }

    // 回る側の斜面(中央の山)。点の並びは wheel-physics.ts の当たり判定と同じ。
    // 中央の軸に隠れる所は除く。
    for (let i = 4; i < 22; i++) {
      const t = i / 22;
      const r = cone.innerRadius + t * (cone.outerRadius - cone.innerRadius);
      near(
        heightAt(rotor, r, (5 * TAU) / 128),
        cone.innerHeight + t * (cone.outerHeight - cone.innerHeight) + 0.006 * (t * t - t),
        0.0008,
        `${file} の半径${r.toFixed(4)}の中央の山の高さ`,
      );
    }

    // ピンの数と高さ。
    for (let i = 0; i < deflectors.count; i++)
      near(
        heightAt(fixed, deflectors.radius, ((i + 0.5) * TAU) / deflectors.count),
        deflectors.height + deflectors.topLift,
        0.001,
        `${file} の${i + 1}番目のピンの高さ`,
      );
  }
});

test("ウィールの形の値は、外径約94cm、ふちからポケットの底まで約11cmで、GLBのふちの高さと合う", async () => {
  const { outerRadius, trackWallTop, pockets } = wheelGeometry;
  near(outerRadius, 0.47, 0.005, "外側の半径");
  near(trackWallTop - pockets.floorHeight, 0.11, 0.01, "ふちからポケットの底まで");
  for (const file of FILES) {
    const scene = await loadShapes(`../../public/roulette/${file}`);
    const fixed = scene.getObjectByName("WheelFixed");
    assert.ok(fixed, `${file}: WheelFixed がない`);
    const top = new THREE.Box3().setFromObject(fixed).max.y;
    // ふちの上には、約5mmの丸い飾りがある。
    near(top, trackWallTop + 0.005, 0.001, `${file} のふちの上端`);
  }
});

test("ポケットの面のすぐ下に、別の部品の面が重ならない(重なると黒い斑点が出る)", async () => {
  const { pockets } = wheelGeometry;
  const radii = [0.012, 0.025, 0.035].map((offset) => pockets.innerRadius + offset);
  for (const file of FILES) {
    const scene = await loadShapes(`../../public/roulette/${file}`);
    const rotor = scene.getObjectByName("WheelRotor");
    assert.ok(rotor, `${file}: WheelRotor がない`);
    for (const mesh of meshesOf(rotor))
      mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const parts = meshesOf(rotor).filter((mesh) => /^Pocket_\d+$/.test(mesh.name));
    assert.ok(parts.length >= 37, `${file}: ポケットが ${parts.length} 個しかない`);
    for (const part of parts) {
      const center = new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3());
      const angle = Math.atan2(center.x, -center.z);
      for (const radius of radii) {
        const ray = new THREE.Raycaster(
          new THREE.Vector3(Math.sin(angle) * radius, 1, -Math.cos(angle) * radius),
          new THREE.Vector3(0, -1, 0),
        );
        const hits = ray.intersectObjects(meshesOf(rotor), false);
        const face = hits.find((hit) => hit.object === part);
        assert.ok(face, `${file}: ${part.name} の半径${radius.toFixed(4)}に面がない`);
        const below = hits.find(
          (hit) => hit.object !== part && hit.distance > face.distance - 0.001,
        );
        const gap = below ? below.distance - face.distance : Infinity;
        assert.ok(
          gap >= 0.001,
          `${file}: ${part.name} の半径${radius.toFixed(4)}で、${below?.object.name} との間が ${gap}m`,
        );
      }
    }
  }
});
