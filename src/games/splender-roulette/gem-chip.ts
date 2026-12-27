import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { StackSpec } from "../../../shared/games/common/board/stack-spec.ts";
import {
  GEM_CHIP_ORDER,
  type GemChipKind,
} from "../../../shared/games/splender-roulette/gem-kinds.ts";
import type { ChipRecord } from "../../../shared/games/common/state/chip-model.ts";
import { CHIP_THICKNESS_M } from "../../../shared/games/common/state/chip-model.ts";

export const GEM_CHIP_KINDS = {
  emerald: {
    label: "エメラルド",
    color: "#08712e",
    backing: "#032111",
    transmission: 0.77,
    ior: 1.57,
    roughness: 0.12,
  },
  diamond: {
    label: "ダイヤモンド",
    color: "#f9fcff",
    backing: "#877f78",
    transmission: 0.93,
    ior: 2.42,
    roughness: 0.08,
  },
  sapphire: {
    label: "サファイア",
    color: "#1143c8",
    backing: "#08133d",
    transmission: 0.75,
    ior: 1.77,
    roughness: 0.12,
  },
  onyx: {
    label: "オニキス",
    color: "#1e1c20",
    backing: "#141217",
    transmission: 0.13,
    ior: 1.54,
    roughness: 0.18,
  },
  ruby: {
    label: "ルビー",
    color: "#ad0822",
    backing: "#3a040a",
    transmission: 0.76,
    ior: 1.77,
    roughness: 0.11,
  },
  wild: {
    label: "万能宝石",
    color: "#f3b809",
    backing: "#745106",
    transmission: 0.81,
    ior: 1.56,
    roughness: 0.12,
  },
} as const satisfies Record<GemChipKind, object>;

export async function loadGemChipVisuals() {
  const asset = (await new GLTFLoader().loadAsync("/splender-roulette/gem-chip.glb")).scene;
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  asset.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material])
      materials.add(material);
  });

  const variants = new Map(
    GEM_CHIP_ORDER.map((kind) => {
      const { color, backing, transmission, ior, roughness } = GEM_CHIP_KINDS[kind];
      const stone = new THREE.MeshPhysicalMaterial({
        color,
        roughness,
        transmission,
        ior,
        thickness: CHIP_THICKNESS_M,
        attenuationColor: color,
        attenuationDistance: 0.005,
        dispersion: kind === "diamond" ? 0.12 : 0,
        envMapIntensity: 1.15,
      });
      const base = new THREE.MeshStandardMaterial({
        color: backing,
        metalness: 0.43,
        roughness: 0.25,
      });
      materials.add(stone).add(base);
      return [kind, { stone, base }];
    }),
  );

  function createChip(kind: GemChipKind) {
    const model = asset.clone();
    const { stone, base } = variants.get(kind)!;
    function materialFor(source: THREE.Material) {
      if (source.name === "Gemstone") return stone;
      if (source.name === "GemstoneBacking") return base;
      return source;
    }
    model.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.material = Array.isArray(node.material)
        ? node.material.map(materialFor)
        : materialFor(node.material);
    });
    model.userData.gemKind = kind;
    return model;
  }

  let refractive = true;
  return {
    createChip,
    setRefractive(value: boolean) {
      if (refractive === value) return;
      refractive = value;
      for (const [kind, { stone }] of variants) {
        stone.transmission = value ? GEM_CHIP_KINDS[kind].transmission : 0;
        stone.metalness = value ? 0 : 0.24;
      }
    },
    dispose() {
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}

export type GemChipVisuals = Awaited<ReturnType<typeof loadGemChipVisuals>>;

/** Adapt the board's placement layout without using player colors as gemstone identifiers. */
export function createGemBoardVisuals(
  visuals: GemChipVisuals,
  kindForChip: (chip: ChipRecord) => GemChipKind,
) {
  function replaceLayout(group: THREE.Group, stacks: readonly StackSpec[]) {
    group.clear();
    for (const { x, z, chips, baseY = 0 } of stacks) {
      chips.forEach((chip, index) => {
        const model = visuals.createChip(kindForChip(chip));
        model.position.set(x, baseY + index * CHIP_THICKNESS_M, z);
        group.add(model);
      });
    }
  }

  function createLayout(stacks: readonly StackSpec[]) {
    const group = new THREE.Group();
    replaceLayout(group, stacks);
    return group;
  }

  return {
    createLayout,
    replaceLayout,
    createStack: (chips: readonly ChipRecord[], x: number, z: number) =>
      createLayout([{ chips, x, z }]),
    replaceStack: (group: THREE.Group, chips: readonly ChipRecord[], x: number, z: number) =>
      replaceLayout(group, [{ chips, x, z }]),
    dispose: () => visuals.dispose(),
  };
}
