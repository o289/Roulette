import data from "./grand-seven-layout.json" with { type: "json" };

// 卓の置き場。値は `grand-seven-layout.json`(卓のモデルの生成と共通)にある。
// JSON は卓の座標(x は右、y はディーラーの直線の縁を 0 としてプレイヤー側)で、
// ここで three.js の座標(原点は布の中央、y は高さ、+z がプレイヤー側)にする。

export const LAYOUT = data;
export type CardZone = "number" | "bonus" | "second" | "action";
export type PileName = "dealerDeck" | "playerDeck" | "discard";
export type BetKind = "bet" | "add" | "payout";
export type FeltSlot = { x: number; y: number; z: number; yaw: number };

/** 重ねた札の、1枚あたりの高さと、布からの隙間。 */
const CARD_PITCH = 0.0014;
const CARD_LIFT = 0.0006;
/** 山として見せる枚数の上限。 */
const PILE_LIMITS: Record<PileName, number> = { dealerDeck: 12, playerDeck: 12, discard: 6 };

export const onFelt = (x: number, y: number, height = 0) => ({
  x,
  y: height,
  z: y - data.depth / 2,
});

const seatAngle = (seat: number) => (data.seatAngles[seat]! * Math.PI) / 180;

/** 席の向き(Y 軸まわり)。 */
export const seatYaw = (seat: number) => -(seatAngle(seat) - Math.PI / 2);

/** 席の中の位置(lx は右、ly は手前)。 */
export function seatSpot(seat: number, lx: number, ly: number, height = 0) {
  const angle = seatAngle(seat);
  const turn = angle - Math.PI / 2;
  const { radiusX, radiusY, centerY } = data.seatEllipse;
  return onFelt(
    radiusX * Math.cos(angle) + lx * Math.cos(turn) - ly * Math.sin(turn),
    centerY + radiusY * Math.sin(angle) + lx * Math.sin(turn) + ly * Math.cos(turn),
    height,
  );
}

/** `total` を渡すと、BONUS の枠はデザイン案と同じく、いちばん上の札を枠に合わせて下の札を左へ出す。 */
export function cardSlot(seat: number, zone: CardZone, index: number, total?: number): FeltSlot {
  const [lx, ly] =
    zone === "number"
      ? [(index - 3) * data.numberStep, 0]
      : zone === "bonus"
        ? [
            -data.specialX - (total === undefined ? index : total - 1 - index) * data.stackShift,
            data.specialY,
          ]
        : zone === "second"
          ? [0, data.specialY]
          : [data.specialX + index * data.stackShift, data.specialY];
  return { ...seatSpot(seat, lx, ly, CARD_LIFT + index * CARD_PITCH), yaw: seatYaw(seat) };
}

export function dealerSlot(zone: Exclude<CardZone, "action">, index: number): FeltSlot {
  const { y, step, side } = data.dealer;
  const x =
    zone === "number"
      ? (index - 3) * step
      : zone === "bonus"
        ? -side - index * data.stackShift
        : side;
  return { ...onFelt(x, y, CARD_LIFT + (zone === "number" ? 0 : index * CARD_PITCH)), yaw: 0 };
}

/** BETの丸、追加BETのひし形、払い戻しを置く位置(2つの置き場の手前側の間)。 */
export function betSpot(seat: number, kind: BetKind) {
  if (kind === "payout") return seatSpot(seat, 0, data.betY + 0.09);
  return seatSpot(seat, kind === "bet" ? -data.betX : data.betX, data.betY);
}

/** 山札の受けと、捨て札の受けの中心。 */
export const pileSpot = (pile: PileName) => onFelt(data.piles[pile], data.piles.y);

/** 山として見せる枚数。 */
export const shownPileCards = (pile: PileName, count: number) =>
  Math.max(0, Math.min(count, PILE_LIMITS[pile]));
