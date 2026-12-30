import * as THREE from "three";
import { numberValue } from "../../../../shared/games/grand-seven/cards.ts";
import type { GrandSevenSeat } from "../../../../shared/games/grand-seven/events.ts";
import type { Effect, PlacedCard } from "../presentation/effect-plan.ts";
import { LAYOUT, cardSlot, dealerSlot, seatSpot, seatYaw, onFelt } from "./layout.ts";

// 卓に貼り付く輪と氷。出来事の間だけ出し、凍っている席の氷はラウンドの間出したままにする。

const COLORS = {
  bust: "#ff6b5e",
  gold: "#ffd66b",
  ice: "#9fdcff",
} as const;

/** 数字の列の枠の奥行き。 */
const ROW_DEPTH = LAYOUT.card.length + 0.03;

export function createTableEffects(seatIndex: (seat: GrandSevenSeat) => number | null) {
  const root = new THREE.Group();
  const ringGeometry = new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2);
  const plateGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = (color: string, opacity: number) =>
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      toneMapped: false,
    });
  const materials = {
    bust: material(COLORS.bust, 0.95),
    gold: material(COLORS.gold, 0.95),
    ice: material(COLORS.ice, 0.95),
    frost: material(COLORS.ice, 0.3),
  };

  /** 内側を抜いた四角の枠。大きさごとに1つ作って使い回す。 */
  const frames = new Map<string, THREE.ShapeGeometry>();
  const frameGeometry = (width: number, depth: number) => {
    const key = `${width}:${depth}`;
    let geometry = frames.get(key);
    if (!geometry) {
      const rect = (path: THREE.Path, w: number, d: number) =>
        path
          .moveTo(-w / 2, -d / 2)
          .lineTo(w / 2, -d / 2)
          .lineTo(w / 2, d / 2)
          .lineTo(-w / 2, d / 2)
          .closePath();
      const shape = new THREE.Shape();
      rect(shape, width, depth);
      const hole = new THREE.Path();
      rect(hole, width - 0.018, depth - 0.018);
      shape.holes.push(hole);
      geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      frames.set(key, geometry);
    }
    return geometry;
  };

  function mesh(
    geometry: THREE.BufferGeometry,
    look: keyof typeof materials,
    at: { x: number; z: number },
    yaw: number,
    width: number,
    depth: number,
    height = 0.02,
  ) {
    const object = new THREE.Mesh(geometry, materials[look]);
    object.position.set(at.x, height, at.z);
    object.rotation.y = yaw;
    object.scale.set(width, 1, depth);
    object.renderOrder = 2;
    root.add(object);
    return object;
  }

  /** 数字の列の全体を囲む位置。 */
  const row = (seat: GrandSevenSeat) => {
    const index = seatIndex(seat);
    return index === null
      ? { at: onFelt(0, LAYOUT.dealer.y), yaw: 0, width: 1.1 }
      : { at: seatSpot(index, 0, 0), yaw: seatYaw(index), width: 0.5 };
  };
  const slot = (seat: GrandSevenSeat, zone: "number" | "bonus" | "second", order: number) => {
    const index = seatIndex(seat);
    return index === null ? dealerSlot(zone, order) : cardSlot(index, zone, order);
  };
  const ringAt = (
    look: keyof typeof materials,
    at: { x: number; z: number; yaw: number },
    scale: number,
  ) =>
    mesh(
      ringGeometry,
      look,
      at,
      at.yaw,
      LAYOUT.card.width * 0.62 * scale,
      LAYOUT.card.length * 0.62 * scale,
    );

  return {
    root,
    /** `elapsed` の時点の輪と氷を作り直す。 */
    update(
      effects: readonly Effect[],
      elapsed: number,
      cards: readonly PlacedCard[],
      frozen: readonly GrandSevenSeat[],
    ) {
      root.clear();
      for (const seat of frozen) {
        // 今の出来事で凍る席は、効果が始まるまで氷を出さない。
        if (effects.some((e) => e.name === "freeze" && e.seat === seat && elapsed < e.startMs))
          continue;
        const { at, yaw, width } = row(seat);
        mesh(plateGeometry, "frost", at, yaw, width, ROW_DEPTH, 0.019);
      }
      for (const effect of effects) {
        if (elapsed < effect.startMs || elapsed >= effect.endMs) continue;
        const progress = (elapsed - effect.startMs) / (effect.endMs - effect.startMs);
        /** 現れる時に少し大きく、すぐ置き場の大きさになる。 */
        const scale = 1 + 0.5 * Math.max(0, 1 - progress * 5);
        const { seat, name } = effect;
        if (name === "bust") {
          const numbers = cards.filter((c) => c.seat === seat && c.zone === "number");
          const last = numbers.at(-1);
          const value = last?.face ? numberValue(last.face) : null;
          for (const card of numbers)
            if (card.face && numberValue(card.face) === value)
              ringAt("bust", slot(seat, "number", card.index), scale);
        } else if (name === "freeze") {
          const { at, yaw, width } = row(seat);
          mesh(plateGeometry, "frost", at, yaw, width, ROW_DEPTH, 0.022);
          mesh(frameGeometry(width + 0.03, ROW_DEPTH), "ice", at, yaw, scale, scale, 0.023);
        } else if (name === "bonus" || name === "double")
          ringAt("gold", slot(seat, "bonus", 0), scale);
        else if (name === "secondChance") ringAt("gold", slot(seat, "second", 0), scale);
        else if (name === "grandSeven" || name === "flipThree" || name === "win") {
          const { at, yaw, width } = row(seat);
          mesh(frameGeometry(width + 0.05, ROW_DEPTH + 0.02), "gold", at, yaw, scale, scale);
        }
      }
    },
    dispose() {
      root.removeFromParent();
      ringGeometry.dispose();
      plateGeometry.dispose();
      frames.forEach((geometry) => geometry.dispose());
      Object.values(materials).forEach((value) => value.dispose());
    },
  };
}
