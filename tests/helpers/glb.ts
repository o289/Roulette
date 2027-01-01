import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// GLB のモデルをブラウザの外で調べる部品。ファイル名は、tests/ の1つ下のフォルダから見た相対パス。

type Primitive = {
  attributes: { COLOR_0?: number };
  material?: number;
  mode?: number;
  targets?: unknown[];
};
type Gltf = {
  meshes?: { primitives: Primitive[] }[];
  materials?: { alphaMode?: string; extensions?: Record<string, unknown> }[];
  nodes?: { extensions?: Record<string, unknown> }[];
  images?: unknown[];
  textures?: unknown[];
  animations?: unknown[];
  skins?: unknown[];
  extensions?: Record<string, unknown>;
  extensionsUsed?: string[];
};

/** GLB を、中身の一覧(JSON)と、残りの部分(形の数値)に分ける。 */
export function readGlb(file: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
  assert.equal(bytes.toString("latin1", 0, 4), "glTF");
  const length = bytes.readUInt32LE(12);
  return {
    json: JSON.parse(bytes.toString("utf8", 20, 20 + length)) as Gltf,
    rest: bytes.subarray(20 + length),
  };
}

/** 画面と同じ読み込み方で開く。形だけを見るので、ブラウザの外で読めない画像と材質は外す。 */
export async function loadShapes(file: string) {
  const { json, rest } = readGlb(file);
  delete json.images;
  delete json.textures;
  delete json.materials;
  for (const mesh of json.meshes ?? [])
    for (const primitive of mesh.primitives) delete primitive.material;
  let text = JSON.stringify(json);
  text += " ".repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const chunk = Buffer.from(text);
  const header = Buffer.alloc(20);
  header.write("glTF", 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + chunk.length + rest.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  header.write("JSON", 16);
  const glb = new Uint8Array(Buffer.concat([header, chunk, rest]));
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer, "");
  scene.updateMatrixWorld(true);
  return scene;
}

export function meshesOf(root: THREE.Object3D) {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  return meshes;
}

/** 画面に置かれる形の、すべての三角形(置いた後の座標)。同じ形を複数置く場合は、置く数だけ返す。 */
export function trianglesOf(mesh: THREE.Mesh) {
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  const count = (index ?? position).count;
  const placements: THREE.Matrix4[] = [];
  if (mesh instanceof THREE.InstancedMesh)
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      placements.push(matrix.premultiply(mesh.matrixWorld));
    }
  else placements.push(mesh.matrixWorld);
  return placements.flatMap((matrix) =>
    Array.from({ length: count / 3 }, (_, triangle) =>
      [0, 1, 2].map((corner) => {
        const i = triangle * 3 + corner;
        return new THREE.Vector3()
          .fromBufferAttribute(position, index ? index.getX(i) : i)
          .applyMatrix4(matrix);
      }),
    ),
  );
}
