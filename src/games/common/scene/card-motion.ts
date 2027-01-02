import * as THREE from "three";
import { tableCameraEase } from "./table-camera-ease.ts";

// カードの動き。姿勢の計算と、配る・公開・引くの割り付け(動き1回の長さに対する割合)。

export type CardPose = { position: THREE.Vector3; turn: THREE.Quaternion; scale: number };

/** 動きの中の場所。`source` は山、`destination` は置き場。 */
export type CardPoint = "source" | "center" | "destination";
export type CardMotionStep = {
  from: CardPoint;
  to: CardPoint;
  start: number;
  end: number;
  /** 動き始めと終わりの向き。 */
  fromFaceUp: boolean;
  faceUp: boolean;
  /** 動き終わりに、大きく見せる大きさにする。 */
  enlarged: boolean;
};

const step = (
  from: CardPoint,
  to: CardPoint,
  start: number,
  end: number,
  fromFaceUp: boolean,
  faceUp: boolean,
  enlarged = false,
): CardMotionStep => ({ from, to, start, end, fromFaceUp, faceUp, enlarged });

export const CARD_ALLOCATION = {
  /** 裏向きの山から置き場へ直接配る。 */
  deal: (faceUp: boolean) => [step("source", "destination", 0, 1, false, faceUp)],
  /** 置き場の伏せた札を、その場でめくる。 */
  reveal: () => [step("destination", "destination", 0, 0.6, false, true)],
  /** 中央へ出して、めくって大きく見せ、置き場へ移る。`landed` は置き場に着く割合。 */
  draw: (landed: number, faceUp: boolean) => [
    step("source", "center", 0, landed * 0.3, false, false),
    step("center", "center", landed * 0.3, landed * 0.5, false, true, true),
    step("center", "destination", landed * 0.7, landed, true, faceUp),
  ],
};

/** 中央で大きく見せる時の、画面の高さに対する札の長さ。 */
const CENTER_CARD_HEIGHT = 0.3;
/** 別の場所へ移る時の、弧の高さ。 */
const ARC_HEIGHT = 0.1;
const FORWARD = new THREE.Vector3(0, 0, 1);
const TO_CAMERA = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

/**
 * 中央の姿勢(表がカメラの正面)。`target` は視点が見ている点。
 * `scale` は、今の視点で、長さ `cardLength` の札が画面の高さの一定の割合になる倍率。
 */
export function centerCardPose(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3Like,
  cardLength: number,
): CardPose {
  const position = new THREE.Vector3().copy(target).lerp(camera.position, 0.25);
  const distance = camera.position.distanceTo(position);
  const visible = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return {
    position,
    turn: camera.quaternion.clone().multiply(TO_CAMERA),
    scale: (visible * CENTER_CARD_HEIGHT) / cardLength,
  };
}

/** 札を置く。`faceAmount` は 1 で表、0 で裏、間はめくる途中。 */
export function placeCard(
  visual: { readonly object: THREE.Object3D; showSides(front: boolean, back: boolean): void },
  pose: CardPose,
  faceAmount: number,
) {
  visual.object.position.copy(pose.position);
  const roll = new THREE.Quaternion().setFromAxisAngle(FORWARD, Math.PI * (1 - faceAmount));
  visual.object.quaternion.copy(pose.turn).multiply(roll);
  visual.object.scale.setScalar(pose.scale);
  visual.object.visible = true;
  visual.showSides(faceAmount > 0, faceAmount < 1);
}

/** `from` から `to` へ移る途中に札を置く。`progress` は時間の進み(0〜1)。`arc` は弧を描く。 */
export function moveCard(
  visual: Parameters<typeof placeCard>[0],
  from: CardPose & { faceUp: boolean },
  to: CardPose & { faceUp: boolean },
  progress: number,
  arc: boolean,
) {
  const eased = tableCameraEase(progress);
  const position = from.position.clone().lerp(to.position, eased);
  if (arc) position.y += Math.sin(Math.PI * eased) * ARC_HEIGHT;
  placeCard(
    visual,
    {
      position,
      turn: from.turn.clone().slerp(to.turn, eased),
      scale: THREE.MathUtils.lerp(from.scale, to.scale, eased),
    },
    THREE.MathUtils.lerp(from.faceUp ? 1 : 0, to.faceUp ? 1 : 0, eased),
  );
}
