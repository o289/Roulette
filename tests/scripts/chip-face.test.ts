// @vitest-environment jsdom
// Issue #231: 3Dチップの色は金額だけで決まり、一番上のチップの中央に金額が出る。
import assert from "node:assert/strict";
import * as THREE from "three";
import { beforeAll, test, vi } from "vite-plus/test";
import { CHIP_COLOR_RANGES } from "../helpers/chip-colors.ts";
import { createChipVisualFactory } from "../../src/games/common/scene/chip-scene.ts";
import type { ChipOwner, ChipRecord } from "../../shared/games/common/state/chip-model.ts";

// jsdom では GLB を読めないので、本体と面と金の輪の3部品だけを持つ代わりのモデルにする。
vi.mock("three/examples/jsm/loaders/GLTFLoader.js", async () => {
  const three = await import("three");
  return {
    GLTFLoader: class {
      async loadAsync() {
        const scene = new three.Group();
        for (const name of ["Chip_Clay", "Chip_Face", "Champagne_Gold"]) {
          const material = new three.MeshStandardMaterial();
          material.name = name;
          scene.add(new three.Mesh(new three.BoxGeometry(), material));
        }
        return { scene };
      }
    },
  };
});

/** 金額の絵(canvas)ごとに、書いた文字を覚える。 */
const written = new Map<HTMLCanvasElement, string[]>();
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    const texts = written.get(this) ?? [];
    written.set(this, texts);
    return new Proxy(
      { fillText: (text: string) => void texts.push(text) } as Record<string, unknown>,
      {
        get: (target, key: string) =>
          key in target ? target[key] : () => ({ addColorStop() {}, width: 0 }),
        set: () => true,
      },
    );
  } as never;
});

const chip = (id: string, owner: ChipOwner, denomination: number): ChipRecord =>
  ({ id, owner, denomination, location: id }) as ChipRecord;

async function factory() {
  const made = createChipVisualFactory();
  assert.ok(await made.ready);
  return made;
}

const OWNERS: ChipOwner[] = ["red", "blue", "green", "black", "gold", "purple"];

test("同じ額面のチップは、置いた人が違っても同じ色になる", async () => {
  const chips = await factory();
  /** 色を塗り分けている部品ごとの、部品の名前と色。 */
  const painted = (owner: ChipOwner, value: number) =>
    chips
      .createStack([chip(`${owner}-${value}`, owner, value)], 0, 0)
      .children.filter((child) => (child as THREE.InstancedMesh).instanceColor)
      .map((child) => {
        const mesh = child as THREE.InstancedMesh;
        const color = new THREE.Color();
        mesh.getColorAt(0, color);
        return { part: (mesh.material as THREE.Material).name, color };
      });
  for (const [value, name, matches] of CHIP_COLOR_RANGES) {
    const first = painted(OWNERS[0]!, value);
    const body = first.find(({ part }) => part === "Chip_Clay");
    assert.ok(body, `${value} の本体に色がある`);
    const hsl = { h: 0, s: 0, l: 0 };
    body.color.getHSL(hsl, THREE.SRGBColorSpace);
    assert.ok(
      matches(hsl.h * 360, hsl.s, hsl.l),
      `${value} は${name}: #${body.color.getHexString()}`,
    );
    const hex = (parts: typeof first) =>
      parts.map(({ part, color }) => `${part} #${color.getHexString()}`);
    for (const owner of OWNERS.slice(1))
      assert.deepEqual(hex(painted(owner, value)), hex(first), `${value} の ${owner}`);
  }
  chips.dispose();
});

test("金の輪を描く材質にも、地の色を保つシェーダーが掛かる", async () => {
  const chips = await factory();
  const materials = chips
    .createStack([chip("gold-ring", "red", 5)], 0, 0)
    .children.map((child) => (child as THREE.InstancedMesh).material as THREE.Material);
  const gold = materials.find((material) => material.name === "Champagne_Gold");
  const clay = materials.find((material) => material.name === "Chip_Clay");
  assert.ok(gold && clay, "金の輪と本体を描いている");
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard!;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  gold.onBeforeCompile(shader as never, undefined as never);
  assert.match(shader.fragmentShader, /chipColor = diffuseColor\.rgb/);
  assert.match(shader.fragmentShader, /outgoingLight = mix\(.*chipColor/);
  // 本体と割合が違うので、同じシェーダーを使い回さない。
  assert.notEqual(gold.customProgramCacheKey(), clay.customProgramCacheKey());
  chips.dispose();
});

test("一番上のチップの中央に、その額面の金額が出る", async () => {
  const chips = await factory();
  for (const [value] of CHIP_COLOR_RANGES) {
    // 下のチップの額は出ない。
    const under = value === 5 ? 10 : 5;
    const group = chips.createStack(
      [chip(`under-${value}`, "red", under), chip(`top-${value}`, "red", value)],
      0.2,
      0.3,
    );
    const labels = group.children.filter(
      (child) => child.userData.denomination !== undefined,
    ) as THREE.InstancedMesh[];
    assert.deepEqual(
      labels.map((label) => [label.userData.denomination, label.count]),
      [[value, 1]],
    );
    const material = labels[0]!.material as THREE.MeshBasicMaterial;
    const image = (material.map as THREE.CanvasTexture).image as HTMLCanvasElement;
    assert.deepEqual(written.get(image), [value.toLocaleString("en-US")]);
    const matrix = new THREE.Matrix4();
    labels[0]!.getMatrixAt(0, matrix);
    const at = new THREE.Vector3().setFromMatrixPosition(matrix);
    assert.ok(Math.abs(at.x - 0.2) < 0.002 && Math.abs(at.z - 0.3) < 0.002, "中央");
    assert.ok(at.y > 0.0033, "上のチップの上");
  }
  chips.dispose();
});
