import {
  CHIP_PLAYER_NUMBERS,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenEvent } from "../../../../shared/games/grand-seven/events.ts";
import { onFelt, seatSpot, seatYaw } from "./layout.ts";

export type CameraPose = {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  /** 縦の画角(度)。 */
  fov: number;
};

/** デザイン案の画面(1280×720、奥行き 1500px)と同じ画角。 */
const DESIGN_FOV = (2 * Math.atan(360 / 1500) * 180) / Math.PI;
const DESIGN_ASPECT = 16 / 9;
const TABLE_VIEW = { tilt: 30, distance: 6.5, y: 1.16 };
const SEAT_VIEW = { tilt: 24, distance: 2.5, ly: -0.05 };

/** 16:9 より縦に長い画面は、横に入る範囲を保つように画角を広げる。 */
function fovFor(aspect: number) {
  if (aspect >= DESIGN_ASPECT) return DESIGN_FOV;
  const half = Math.tan((DESIGN_FOV * Math.PI) / 360) * (DESIGN_ASPECT / aspect);
  return (2 * Math.atan(half) * 180) / Math.PI;
}

/** `focus` は卓の全体か、席の番号(0〜5)。 */
export function cameraPose(focus: "table" | number, aspect: number): CameraPose {
  const seat = focus === "table" ? null : focus;
  const view = seat === null ? TABLE_VIEW : SEAT_VIEW;
  const target = seat === null ? onFelt(0, TABLE_VIEW.y) : seatSpot(seat, 0, SEAT_VIEW.ly);
  const tilt = (view.tilt * Math.PI) / 180;
  const yaw = seat === null ? 0 : seatYaw(seat);
  return {
    position: {
      x: target.x + view.distance * Math.sin(tilt) * Math.sin(yaw),
      y: view.distance * Math.cos(tilt),
      z: target.z + view.distance * Math.sin(tilt) * Math.cos(yaw),
    },
    target,
    fov: fovFor(aspect),
  };
}

/**
 * 出来事の再生中の視点。状態は出来事を適用した後の形(番は次の席)なので、出来事の対象の席で決める。
 * 自分が対象なら自分の席、ほかは卓の全体。配布は、卓の全体のままにする。
 */
export function cueFocus(event: GrandSevenEvent, me: ChipOwner): "table" | number {
  const seat =
    event.type === "draw"
      ? event.source === "deal"
        ? null
        : event.to
      : event.type === "flipThreeStart" || event.type === "flipThreeEnd"
        ? event.to
        : event.type === "cashOut"
          ? event.owner
          : null;
  return seat === me ? CHIP_PLAYER_NUMBERS[me] - 1 : "table";
}

/** 自分の番の間は自分の席に寄せ、ほかは卓の全体にする。 */
export function cameraFocus(state: {
  phase: string;
  active: string | null;
  me: ChipOwner;
}): "table" | number {
  const own =
    state.active === state.me && ["turn", "flipThreeBet", "drawing"].includes(state.phase);
  return own ? CHIP_PLAYER_NUMBERS[state.me] - 1 : "table";
}
