import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import {
  BET_X,
  BET_Y,
  CARD_LENGTH,
  CARD_WIDTH,
  DEALER_SIDE,
  DEALER_STEP,
  DEALER_Y,
  NUMBER_STEP,
  PILE_Y,
  SPECIAL_X,
  SPECIAL_Y,
  feltOutline,
  onFelt,
  seatPoint,
  seatYaw,
} from "../helpers/grand-seven-table.ts";

const layout = () => import("../../src/games/grand-seven/scene/layout.ts");
const SEATS = [0, 1, 2, 3, 4, 5] as const;
const CHIP = 0.082; // この卓のチップの直径(デザイン案)

type Point = { x: number; z: number };

function rect(center: Point, yaw: number, width: number, length: number): Point[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return (
    [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ] as const
  ).map(([a, b]) => ({
    x: center.x + (a * width * c + b * length * s) / 2,
    z: center.z + (-a * width * s + b * length * c) / 2,
  }));
}

/** 凸多角形の中にあるか。 */
function inside(point: Point, polygon: readonly Point[]) {
  const sides = polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    return Math.sign((b.x - a.x) * (point.z - a.z) - (b.z - a.z) * (point.x - a.x));
  });
  return !(sides.includes(1) && sides.includes(-1));
}

/** 2つの凸多角形が重なるか(分離軸)。 */
function overlaps(a: readonly Point[], b: readonly Point[]) {
  return [a, b].every((polygon) =>
    polygon.every((p, i) => {
      const q = polygon[(i + 1) % polygon.length]!;
      const project = (v: Point) => v.x * (q.z - p.z) - v.z * (q.x - p.x);
      const left = a.map(project);
      const right = b.map(project);
      return Math.max(...left) > Math.min(...right) && Math.max(...right) > Math.min(...left);
    }),
  );
}

test("6席の置き場は、布の内側にあり、互いに重ならない", async () => {
  const { cardSlot, betSpot } = await layout();
  const seats = SEATS.map((seat) => {
    const cards = [
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => cardSlot(seat, "number", i)),
      // BONUS の枠に入る札は、加算5枚と×2の最大6枚。
      ...[0, 1, 2, 3, 4, 5].map((i) => cardSlot(seat, "bonus", i)),
      cardSlot(seat, "second", 0),
      cardSlot(seat, "action", 0),
    ].map((slot) => rect(slot, slot.yaw, CARD_WIDTH, CARD_LENGTH));
    const bets = (["bet", "add"] as const).map((kind) =>
      rect(betSpot(seat, kind), seatYaw(seat), CHIP, CHIP),
    );
    return [...cards, ...bets];
  });
  for (const seat of SEATS) {
    // SECOND CHANCE の枠は、札より少し大きい(幅135mm、奥行き184mm)。
    const slot = cardSlot(seat, "second", 0);
    const frame = rect(slot, slot.yaw, CARD_WIDTH + 0.009, 0.184);
    for (let i = 0; i < 6; i++) {
      const bonus = cardSlot(seat, "bonus", i);
      assert.ok(
        !overlaps(rect(bonus, bonus.yaw, CARD_WIDTH, CARD_LENGTH), frame),
        `席${seat + 1}の BONUS ${i + 1}枚目が SECOND CHANCE の枠に重なる`,
      );
    }
  }
  const felt = feltOutline();
  seats.forEach((shapes, seat) => {
    for (const point of shapes.flat())
      assert.ok(inside(point, felt), `席${seat + 1}の置き場が布の外に出る`);
    seats.slice(seat + 1).forEach((others, offset) => {
      assert.ok(
        !shapes.some((a) => others.some((b) => overlaps(a, b))),
        `席${seat + 1}と席${seat + offset + 2}の置き場が重なる`,
      );
    });
  });
});

test("席の札(数字7枠、BONUS、SECOND CHANCE、ACTION)とBETの丸は、席の角度で置かれる", async () => {
  const { cardSlot, betSpot } = await layout();
  const near = (actual: Point, expected: Point, label: string) =>
    assert.ok(
      Math.hypot(actual.x - expected.x, actual.z - expected.z) < 0.001,
      `${label}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`,
    );
  for (const seat of SEATS) {
    const slots = [
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => ({
        zone: "number" as const,
        index: i,
        at: seatPoint(seat, (i - 3) * NUMBER_STEP, 0),
      })),
      { zone: "bonus" as const, index: 0, at: seatPoint(seat, -SPECIAL_X, SPECIAL_Y) },
      { zone: "second" as const, index: 0, at: seatPoint(seat, 0, SPECIAL_Y) },
      { zone: "action" as const, index: 0, at: seatPoint(seat, SPECIAL_X, SPECIAL_Y) },
    ];
    for (const { zone, index, at } of slots) {
      const slot = cardSlot(seat, zone, index);
      near(slot, at, `席${seat + 1} ${zone} ${index}`);
      const turn = slot.yaw - seatYaw(seat);
      assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.001, "札の向き");
      assert.ok(slot.y >= 0 && slot.y < 0.05, "札は布の上に置く");
    }
    // 重ねた数字の札は、後の札ほど上に置く。
    for (let i = 1; i < 7; i++)
      assert.ok(cardSlot(seat, "number", i).y > cardSlot(seat, "number", i - 1).y);
    near(betSpot(seat, "bet"), seatPoint(seat, -BET_X, BET_Y), `席${seat + 1} BET`);
    near(betSpot(seat, "add"), seatPoint(seat, BET_X, BET_Y), `席${seat + 1} 追加BET`);
  }
});

test("ディーラーの7枠と BONUS、SECOND CHANCE の札は、ディーラーの置き場に置かれる", async () => {
  const { dealerSlot } = await layout();
  const slots = [
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => ["number", i, (i - 3) * DEALER_STEP] as const),
    ["bonus", 0, -DEALER_SIDE] as const,
    ["second", 0, DEALER_SIDE] as const,
  ];
  for (const [zone, index, x] of slots) {
    const slot = dealerSlot(zone, index);
    const design = onFelt(x, DEALER_Y);
    assert.ok(Math.hypot(slot.x - design.x, slot.z - design.z) < 0.001, `${zone} ${index} の位置`);
    assert.ok(Math.abs(Math.atan2(Math.sin(slot.yaw), Math.cos(slot.yaw))) < 0.001, "札の向き");
    assert.ok(slot.y >= 0 && slot.y < 0.05, "札は布の上に置く");
  }
});

/** GLB の中の部品の、水平面の中心(部品の位置と、頂点の範囲の中心の和)。 */
function partCenter(file: string, name: string): Point {
  const glb = readFileSync(new URL(file, import.meta.url));
  const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8"));
  const node = gltf.nodes.find((candidate: { name: string }) => candidate.name === name);
  assert.ok(node, `卓のモデルに ${name} がある`);
  const boxes = gltf.meshes[node.mesh].primitives.map(
    (primitive: { attributes: { POSITION: number } }) =>
      gltf.accessors[primitive.attributes.POSITION],
  );
  const center = (axis: number) =>
    (Math.min(...boxes.map((box: { min: number[] }) => box.min[axis]!)) +
      Math.max(...boxes.map((box: { max: number[] }) => box.max[axis]!))) /
      2 +
    (node.translation?.[axis] ?? 0);
  return { x: center(0), z: center(2) };
}

test("山札と捨て札の位置は、卓のモデルの受けと一致する", async () => {
  const { pileSpot } = await layout();
  const piles = [
    ["dealerDeck", "DealerShoeRim", -0.95],
    ["playerDeck", "PlayerShoeRim", 0.83],
    ["discard", "DiscardTrayRim", 1.04],
  ] as const;
  for (const [pile, part, x] of piles) {
    const spot = pileSpot(pile);
    const rim = partCenter("../../public/grand-seven/table.glb", part);
    assert.ok(Math.hypot(spot.x - rim.x, spot.z - rim.z) < 0.002, `${pile} が受けとずれる`);
    const design = onFelt(x, PILE_Y);
    assert.ok(Math.hypot(spot.x - design.x, spot.z - design.z) < 0.002, `${pile} の位置`);
  }
});
