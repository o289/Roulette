import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export type CardVisual = {
  /** 中心が原点の札1枚。表は +y、絵の上は -z。 */
  readonly object: THREE.Group;
  /** 表と裏の材質。 */
  readonly materials: readonly THREE.MeshBasicMaterial[];
  /** 向こう側の面は描かない(描画の回数を減らす)。裏返す途中は両方を描く。 */
  showSides(front: boolean, back: boolean): void;
  dispose(): void;
};

type CardSource<Face extends string> = {
  /** 札の形の GLB の場所。 */
  model: string;
  /** 表の絵の名前(裏の絵の `back` を除く)。 */
  faces: readonly Face[];
  /** 絵の名前(`back` を含む)から、画像の場所を返す。 */
  faceUrl(name: string): string;
  thickness: number;
  /** 絵の付いた材質に、ゲームごとの見せ方を足す。 */
  decorate?(material: THREE.MeshBasicMaterial): void;
};

/** 形の GLB と、絵ごとに1つのテクスチャ。札を作るたびに、絵は使い回す。 */
export async function createCardVisuals<Face extends string>({
  model,
  faces,
  faceUrl,
  thickness,
  decorate,
}: CardSource<Face>) {
  const names = [...faces, "back"];
  const textureLoader = new THREE.TextureLoader();
  const [gltf, textures] = await Promise.all([
    new GLTFLoader().loadAsync(model),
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
    node.geometry.applyMatrix4(node.matrixWorld).translate(0, -thickness / 2, 0);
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
  const cardMaterial = (name: string) => {
    const material = new THREE.MeshBasicMaterial({ map: maps.get(name)!, toneMapped: false });
    decorate?.(material);
    return material;
  };
  const pileBack = cardMaterial("back");

  return {
    create(face: Face | null): CardVisual {
      const materials = [cardMaterial(face ?? "back"), cardMaterial("back")];
      const meshes = [
        new THREE.Mesh(front, materials[0]),
        new THREE.Mesh(back, materials[1]),
        new THREE.Mesh(edge, edgeMaterial),
      ];
      const object = new THREE.Group();
      object.add(...meshes);
      return {
        object,
        materials,
        showSides(showFront, showBack) {
          meshes[0]!.visible = showFront;
          meshes[1]!.visible = showBack;
        },
        dispose() {
          object.removeFromParent();
          materials.forEach((material) => material.dispose());
        },
      };
    },
    /** 裏向きの山。側面は枚数ぶん、裏の絵はいちばん上の1枚だけを描く。 */
    createPile(limit: number) {
      const pitch = thickness * 1.6;
      const edges = new THREE.InstancedMesh(edge, edgeMaterial, limit);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < limit; i++)
        edges.setMatrixAt(
          i,
          matrix.makeRotationY(0.03 * Math.sin(i * 3)).setPosition(0, (i + 0.5) * pitch, 0),
        );
      const top = new THREE.Mesh(front, pileBack);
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
      pileBack.dispose();
    },
  };
}
