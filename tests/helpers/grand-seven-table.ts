// GRAND SEVEN の半円の卓の、採用済みの配置(`scripts/grand-seven-model/table.py` の値)。
// 卓の座標は m で、x は右、y はディーラーの直線の縁を 0 としてプレイヤー側へ増える。

export const SEAT_ANGLES = [164, 134, 104, 76, 46, 16] as const; // 左から PLAYER 1〜6
export const CARD_WIDTH = 0.126;
export const CARD_LENGTH = 0.176;
export const NUMBER_STEP = 0.057;
export const SPECIAL_X = 0.145;
export const SPECIAL_Y = -0.239;
export const BET_X = 0.075;
export const BET_Y = 0.185;
export const DEALER_STEP = 0.147;
export const DEALER_SIDE = 0.645;
export const DEALER_Y = 0.385;
export const PILE_Y = 0.3;

const HALF_W = 2.05;
const DEPTH = 2.02;
const SIDE_END = 0.22;

/** 卓の座標を、three.js の水平面の座標にする(原点は布の中央、+z がプレイヤー側)。 */
export const onFelt = (x: number, y: number) => ({ x, z: y - DEPTH / 2 });

/** 席の中の位置(lx は右、ly は手前)を、three.js の座標にする。 */
export function seatPoint(seat: number, lx: number, ly: number) {
  const angle = (SEAT_ANGLES[seat]! * Math.PI) / 180;
  const turn = angle - Math.PI / 2;
  return onFelt(
    1.62 * Math.cos(angle) + lx * Math.cos(turn) - ly * Math.sin(turn),
    0.14 + 1.46 * Math.sin(angle) + lx * Math.sin(turn) + ly * Math.cos(turn),
  );
}

/** 席の向き(three.js の Y 軸まわり)。 */
export const seatYaw = (seat: number) => -((SEAT_ANGLES[seat]! - 90) * Math.PI) / 180;

/** 布の輪郭(D形、凸)。three.js の水平面の座標。 */
export function feltOutline() {
  type Point = [number, number];
  const bezier = (p0: Point, p1: Point, p2: Point, p3: Point) =>
    Array.from({ length: 40 }, (_, i) => {
      const t = i / 40;
      const at = (k: 0 | 1) =>
        (1 - t) ** 3 * p0[k] +
        3 * (1 - t) ** 2 * t * p1[k] +
        3 * (1 - t) * t * t * p2[k] +
        t ** 3 * p3[k];
      return [at(0), at(1)] as Point;
    });
  const points: Point[] = [
    [-HALF_W, 0],
    [HALF_W, 0],
    ...bezier([HALF_W, SIDE_END], [HALF_W, 1.32], [1.13, DEPTH], [0, DEPTH]),
    ...bezier([0, DEPTH], [-1.13, DEPTH], [-HALF_W, 1.32], [-HALF_W, SIDE_END]),
    [-HALF_W, SIDE_END],
  ];
  return points.map(([x, y]) => onFelt(x, y));
}
