import type { RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import * as THREE from "three";
import { BOARD_METERS } from "../../../../shared/games/common/board/board-model.ts";
import { createBoardTextureCanvas } from "./board-texture.ts";
import { TABLE_ANCHORS } from "../scene/table-model.ts";

// ライティング前のフェルト織り込みテクスチャの線形輝度。
const FELT_LUMINANCE = 0.008;
const FELT_SURFACE_NAME = "Felt_Playing_Surface";

export function applyBoardPrint(table: THREE.Group, variant?: RouletteVariant) {
  const felt = table.getObjectByName(FELT_SURFACE_NAME);
  if (!(felt instanceof THREE.Mesh) || !(felt.material instanceof THREE.MeshStandardMaterial)) {
    throw new Error("Casino table is missing its felt surface material");
  }

  return applyFeltBoardPrint(felt.material, TABLE_ANCHORS.board, FELT_LUMINANCE, variant);
}

export function applyFeltBoardPrint(
  material: THREE.MeshStandardMaterial,
  center: { x: number; z: number },
  feltLuminance: number,
  variant?: RouletteVariant,
) {
  const ink = new THREE.CanvasTexture(createBoardTextureCanvas({ printed: true, variant }));
  ink.colorSpace = THREE.SRGBColorSpace;
  ink.anisotropy = 8;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.boardInk = { value: ink };
    shader.uniforms.boardCenter = { value: new THREE.Vector2(center.x, center.z) };
    shader.uniforms.boardSize = {
      value: new THREE.Vector2(BOARD_METERS.width, BOARD_METERS.height),
    };
    shader.uniforms.feltLuminance = { value: feltLuminance };

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vBoardWorld;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvBoardWorld = (modelMatrix * vec4(transformed, 1.0)).xz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `
        #include <common>
        varying vec2 vBoardWorld;
        uniform sampler2D boardInk;
        uniform vec2 boardCenter;
        uniform vec2 boardSize;
        uniform float feltLuminance;
      `,
      )
      .replace(
        "#include <map_fragment>",
        `
        #include <map_fragment>
        vec2 boardUV = (vBoardWorld - boardCenter) / boardSize;
        boardUV = vec2(boardUV.x, -boardUV.y) + 0.5;
        if (all(greaterThanEqual(boardUV, vec2(0.0))) && all(lessThanEqual(boardUV, vec2(1.0)))) {
          vec4 printColor = texture2D(boardInk, boardUV);
          float yarn = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / feltLuminance;
          float weave = mix(1.0, clamp(yarn, 0.55, 1.45), 0.42);
          diffuseColor.rgb = mix(diffuseColor.rgb, printColor.rgb * weave, printColor.a);
        }
      `,
      );
  };
  material.needsUpdate = true;
  return ink;
}
