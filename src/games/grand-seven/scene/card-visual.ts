import type * as THREE from "three";
import {
  GRAND_SEVEN_FACES,
  type GrandSevenFace,
} from "../../../../shared/games/grand-seven/cards.ts";
import { createCardVisuals, type CardVisual } from "../../common/scene/card-visual.ts";
import { LAYOUT } from "./layout.ts";

/** 灰色(白黒にして暗くする)を、材質ごとの値で切り替えられるようにする。 */
function addGray(material: THREE.MeshBasicMaterial) {
  const gray = { value: 0 };
  material.userData.gray = gray;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGray = gray;
    shader.fragmentShader = `uniform float uGray;\n${shader.fragmentShader}`.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) * 0.32), uGray);`,
    );
  };
  material.customProgramCacheKey = () => "grand-seven-card";
}

export type GrandSevenCardVisual = Omit<CardVisual, "materials"> & {
  setGray(gray: boolean): void;
};

/** GRAND SEVEN の札。形と絵の読み込み、山は共通の部品を使う。 */
export async function createGrandSevenCards() {
  const cards = await createCardVisuals({
    model: "/grand-seven/card.glb",
    faces: GRAND_SEVEN_FACES,
    faceUrl: (name) => `/grand-seven/faces/${name}.webp`,
    thickness: LAYOUT.card.thickness,
    decorate: addGray,
  });
  return {
    create(face: GrandSevenFace | null): GrandSevenCardVisual {
      const { materials, ...visual } = cards.create(face);
      return {
        ...visual,
        setGray(value) {
          for (const material of materials) material.userData.gray.value = value ? 1 : 0;
        },
      };
    },
    createPile: cards.createPile,
    dispose: cards.dispose,
  };
}

export type GrandSevenCards = Awaited<ReturnType<typeof createGrandSevenCards>>;
