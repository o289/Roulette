import { BOARD_METERS, BOARD_TEXTURE_SIZE, type Point } from './board-model.ts';

/** Map a bet anchor into the board plane's local X/Z coordinates in meters. */
export function boardAnchorToLocal(anchor: Point) {
  return {
    x: (anchor.x / BOARD_TEXTURE_SIZE.width - .5) * BOARD_METERS.width,
    z: (anchor.y / BOARD_TEXTURE_SIZE.height - .5) * BOARD_METERS.height,
  };
}

/** Convert a board-plane local point back to the hit-test texture coordinates. */
export function boardTexturePointFromLocal(local: Pick<{ x: number; y: number }, 'x' | 'y'>): Point {
  return {
    x: (local.x / BOARD_METERS.width + .5) * BOARD_TEXTURE_SIZE.width,
    y: (.5 - local.y / BOARD_METERS.height) * BOARD_TEXTURE_SIZE.height,
  };
}
