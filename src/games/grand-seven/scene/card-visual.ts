import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  GRAND_SEVEN_FACES,
  type GrandSevenFace,
} from "../../../../shared/games/grand-seven/cards.ts";
import { LAYOUT } from "./layout.ts";

const THICKNESS = LAYOUT.card.thickness;
const faceUrl = (name: string) => `/grand-seven/faces/${name}.webp`;

/** 灰色(白黒にして暗くする)を、材質ごとの値で切り替えられるようにする。 */
function cardMaterial(map: THREE.Texture) {
  const gray = { value: 0 };
  const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGray = gray;
    shader.fragmentShader = `uniform float uGray;\n${shader.fragmentShader}`.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) * 0.27), uGray);`,
    );
  };
  material.customProgramCacheKey = () => "grand-seven-card";
  return { material, gray };
}

export type GrandSevenCardVisual = {
  /** 中心が原点の札1枚。表は +y、絵の上は -z。 */
  readonly object: THREE.Group;
  setGray(gray: boolean): void;
  /** 向こう側の面は描かない(描画の回数を減らす)。裏返す途中は両方を描く。 */
  showSides(front: boolean, back: boolean): void;
  dispose(): void;
};

/** `card.glb` の形と、絵ごとに1つのテクスチャ。札を作るたびに、絵は使い回す。 */
export async function createGrandSevenCards() {
  const names = [...GRAND_SEVEN_FACES, "back"] as const;
  const textureLoader = new THREE.TextureLoader();
  const [gltf, textures] = await Promise.all([
    new GLTFLoader().loadAsync("/grand-seven/card.glb"),
    Promise.all(names.map((name) => textureLoader.loadAsync(faceUrl(name)))),
  ]);
  const maps = new Map<string, THREE.Texture>(
    names.map((name, i) => {
      const texture = textures[i]!;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.anisotropy = 8;
      return [name, texture];
    }),
  );
  const parts = new Map<string, THREE.Mesh>();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const name = (node.material as THREE.Material).name;
    node.geometry.applyMatrix4(node.matrixWorld).translate(0, -THICKNESS / 2, 0);
    parts.set(name, node);
  });
  const geometry = (name: string) => {
    const part = parts.get(name);
    if (!part) throw new Error(`札のモデルに ${name} がありません`);
    return part.geometry;
  };
  const front = geometry("CardFront");
  const back = geometry("CardBack");
  const edge = geometry("CardEdge");
  const edgeMaterial = new THREE.MeshBasicMaterial({ color: "#b9ab85", toneMapped: false });
  const pileBack = cardMaterial(maps.get("back")!);

  return {
    create(face: GrandSevenFace | null): GrandSevenCardVisual {
      const faceMaterial = cardMaterial(maps.get(face ?? "back")!);
      const backMaterial = cardMaterial(maps.get("back")!);
      const meshes = [
        new THREE.Mesh(front, faceMaterial.material),
        new THREE.Mesh(back, backMaterial.material),
        new THREE.Mesh(edge, edgeMaterial),
      ];
      const object = new THREE.Group();
      object.add(...meshes);
      return {
        object,
        setGray(value) {
          faceMaterial.gray.value = backMaterial.gray.value = value ? 1 : 0;
        },
        showSides(showFront, showBack) {
          meshes[0]!.visible = showFront;
          meshes[1]!.visible = showBack;
        },
        dispose() {
          object.removeFromParent();
          faceMaterial.material.dispose();
          backMaterial.material.dispose();
        },
      };
    },
    /** 裏向きの山。側面は枚数ぶん、裏の絵はいちばん上の1枚だけを描く。 */
    createPile(limit: number) {
      const pitch = THICKNESS * 1.6;
      const edges = new THREE.InstancedMesh(edge, edgeMaterial, limit);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < limit; i++)
        edges.setMatrixAt(
          i,
          matrix.makeRotationY(0.03 * Math.sin(i * 3)).setPosition(0, (i + 0.5) * pitch, 0),
        );
      const top = new THREE.Mesh(front, pileBack.material);
      const object = new THREE.Group();
      object.add(edges, top);
      return {
        object,
        height: (count: number) => count * pitch,
        setCount(count: number) {
          object.visible = count > 0;
          edges.count = count;
          top.position.y = count * pitch;
        },
        dispose: () => edges.dispose(),
      };
    },
    dispose() {
      maps.forEach((map) => map.dispose());
      front.dispose();
      back.dispose();
      edge.dispose();
      edgeMaterial.dispose();
      pileBack.material.dispose();
    },
  };
}

export type GrandSevenCards = Awaited<ReturnType<typeof createGrandSevenCards>>;
