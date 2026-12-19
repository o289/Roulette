import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { StackSpec } from '../scene/chip-scene.ts';
import type { ChipRecord } from '../state/chip-model.ts';
import { CHIP_THICKNESS_M } from '../state/chip-model.ts';

export const GEM_CHIP_KINDS = {
  emerald: { label: 'エメラルド', color: '#08712e', backing: '#032111', transmission: .77, ior: 1.57, roughness: .12 },
  diamond: { label: 'ダイヤモンド', color: '#f9fcff', backing: '#877f78', transmission: .93, ior: 2.42, roughness: .08 },
  sapphire: { label: 'サファイア', color: '#1143c8', backing: '#08133d', transmission: .75, ior: 1.77, roughness: .12 },
  onyx: { label: 'オニキス', color: '#1e1c20', backing: '#141217', transmission: .13, ior: 1.54, roughness: .18 },
  ruby: { label: 'ルビー', color: '#ad0822', backing: '#3a040a', transmission: .76, ior: 1.77, roughness: .11 },
  wild: { label: '万能宝石', color: '#f3b809', backing: '#745106', transmission: .81, ior: 1.56, roughness: .12 },
} as const;

export type GemChipKind = keyof typeof GEM_CHIP_KINDS;
export const GEM_CHIP_ORDER = Object.keys(GEM_CHIP_KINDS) as GemChipKind[];

export async function loadGemChipVisuals() {
  const asset = (await new GLTFLoader().loadAsync('/splender-roulette/gem-chip.glb')).scene;
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  asset.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
  });

  const variants = new Map(GEM_CHIP_ORDER.map((kind) => {
    const { color, backing, transmission, ior, roughness } = GEM_CHIP_KINDS[kind];
    const stone = new THREE.MeshPhysicalMaterial({
      color, roughness, transmission, ior, thickness: CHIP_THICKNESS_M, attenuationColor: color,
      attenuationDistance: .005, dispersion: kind === 'diamond' ? .12 : 0, envMapIntensity: 1.15,
    });
    const base = new THREE.MeshStandardMaterial({ color: backing, metalness: .43, roughness: .25 });
    materials.add(stone).add(base);
    return [kind, { stone, base }];
  }));

  function createChip(kind: GemChipKind) {
    const model = asset.clone();
    const { stone, base } = variants.get(kind)!;
    function materialFor(source: THREE.Material) {
      if (source.name === 'Gemstone') return stone;
      if (source.name === 'GemstoneBacking') return base;
      return source;
    }
    model.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.material = Array.isArray(node.material) ? node.material.map(materialFor) : materialFor(node.material);
    });
    model.userData.gemKind = kind;
    return model;
  }

  return {
    createChip,
    dispose() {
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}

export type GemChipVisuals = Awaited<ReturnType<typeof loadGemChipVisuals>>;

/** Adapt the board's placement layout without using player colors as gemstone identifiers. */
export function createGemBoardVisuals(visuals: GemChipVisuals, kindForChip: (chip: ChipRecord) => GemChipKind) {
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
    createStack: (chips: readonly ChipRecord[], x: number, z: number) => createLayout([{ chips, x, z }]),
    replaceStack: (group: THREE.Group, chips: readonly ChipRecord[], x: number, z: number) =>
      replaceLayout(group, [{ chips, x, z }]),
    dispose: () => visuals.dispose(),
  };
}
