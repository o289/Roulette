// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import { GrandSevenTableScene } from "../../src/games/grand-seven/scene/table-scene.ts";

// 3Dの描画と素材の読み込みだけを代わりにして、映り込み用の部屋とチップの処理は本物を使う。

/** 映り込み用の部屋ごとの、まだ解放していないもの。 */
const studios = vi.hoisted(() => [] as Set<string>[]);

vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  return {
    ...three,
    WebGLRenderer: class {
      domElement = document.createElement("canvas");
      setPixelRatio() {}
      setSize() {}
      render() {}
      dispose() {}
      forceContextLoss() {}
    },
    PMREMGenerator: class {
      fromScene(studio: import("three").Scene) {
        const held = new Set<string>();
        studios.push(held);
        const watch = (label: string, resource: { uuid: string }) => {
          const name = `${label}:${resource.uuid}`;
          held.add(name);
          (
            resource as unknown as import("three").EventDispatcher<{ dispose: object }>
          ).addEventListener("dispose", () => held.delete(name));
        };
        studio.traverse((object) => {
          if (!(object instanceof three.Mesh)) return;
          watch("形", object.geometry);
          watch("材質", object.material as import("three").Material);
          if (object instanceof three.InstancedMesh) watch("並べた箱", object);
        });
        return { texture: null, dispose() {} };
      }
      dispose() {}
    },
  };
});
vi.mock("three/addons/loaders/GLTFLoader.js", async () => {
  const { Group } = await import("three");
  return {
    GLTFLoader: class {
      loadAsync = async () => ({ scene: new Group() });
    },
  };
});
vi.mock("../../src/games/grand-seven/scene/card-visual.ts", async () => {
  const { Group } = await import("three");
  const nothing = () => {};
  return {
    createGrandSevenCards: async () => ({
      createPile: () => ({
        object: new Group(),
        setCount: nothing,
        height: () => 0,
        dispose: nothing,
      }),
      dispose: nothing,
    }),
  };
});

afterEach(() => vi.unstubAllGlobals());

test("GRAND SEVEN の卓の3D画面を開いて閉じると、映り込み用に作った部屋は、並べた箱まですべて解放されている", async () => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const scene = new GrandSevenTableScene(document.createElement("div"));
  await scene.ready;
  scene.dispose();
  assert.ok(studios.length >= 1, "映り込み用の部屋が作られていない");
  assert.deepEqual(
    studios.flatMap((held) => [...held]),
    [],
    "解放していないものが残っている",
  );
});
