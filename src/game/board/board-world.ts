import { BOARD_METERS, BOARD_TEXTURE_SIZE, type Point } from "./board-model.ts";

/** BET基準点をボード面のローカルX/Z座標（メートル）へ変換する。 */
export function boardAnchorToLocal(anchor: Point) {
  return {
    x: (anchor.x / BOARD_TEXTURE_SIZE.width - 0.5) * BOARD_METERS.width,
    z: (anchor.y / BOARD_TEXTURE_SIZE.height - 0.5) * BOARD_METERS.height,
  };
}

/** ボード面のローカル座標をヒット判定テクスチャ座標へ戻す。 */
export function boardTexturePointFromLocal(
  local: Pick<{ x: number; y: number }, "x" | "y">,
): Point {
  return {
    x: (local.x / BOARD_METERS.width + 0.5) * BOARD_TEXTURE_SIZE.width,
    y: (0.5 - local.y / BOARD_METERS.height) * BOARD_TEXTURE_SIZE.height,
  };
}
