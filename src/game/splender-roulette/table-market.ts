import * as THREE from "three";
import {
  CARD_LEVELS,
  type CardFace,
  type CardGemKind,
} from "../../../shared/games/splender-roulette/card-face.ts";
import { CARD_LENGTH, CARD_WIDTH, type CardVisuals } from "./card-visual.ts";
import {
  GEM_CHIP_ORDER,
  type GemChipKind,
} from "../../../shared/games/splender-roulette/gem-kinds.ts";
import { type GemChipVisuals } from "./gem-chip.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
} from "../../../shared/games/common/state/chip-model.ts";
import {
  NOBLE_PORTRAITS,
  type NobleFace,
} from "../../../shared/games/splender-roulette/noble-face.ts";
import { NOBLE_TILE_WIDTH } from "./noble-artwork.ts";
import type { NobleVisuals } from "./noble-visual.ts";
import { SPLENDER_TABLE_LAYOUT } from "./table-camera.ts";

const { market, gems } = SPLENDER_TABLE_LAYOUT;
const upright = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

export function sampleTableAssets() {
  const kinds: readonly CardGemKind[] = ["emerald", "onyx", "sapphire", "ruby", "diamond"];
  const cards = CARD_LEVELS.map((level, i) =>
    Array.from({ length: market.rows[i].count }, (_, position): CardFace => ({
      id: `sample-${level}-${position}`,
      level,
      points: position === 0 && level === 1 ? 0 : i + position + 1,
      discount: kinds[(i + position) % kinds.length],
      gemCost: { emerald: level + 1, ruby: position + 2, ...(level === 3 && { diamond: 12 }) },
      coinCost: [500, 1500, 4500][i],
    })),
  );
  const nobles = Array.from({ length: market.nobles.count }, (_, index): NobleFace => ({
    id: `noble-${index + 1}`,
    portrait: NOBLE_PORTRAITS[index],
    points: 3,
    requirements:
      index % 2 === 0
        ? [
            { kind: kinds[index % 5], cards: 5 },
            { kind: kinds[(index + 1) % 5], cards: 5 },
          ]
        : [
            { kind: kinds[index % 5], cards: 4 },
            { kind: kinds[(index + 1) % 5], cards: 4 },
            { kind: kinds[(index + 2) % 5], cards: 4 },
          ],
  }));
  return { cards, nobles };
}

export type TableMarketData = {
  cards: readonly (readonly CardFace[])[];
  nobles: readonly (NobleFace | null)[];
};

function frameGeometry(width: number, depth: number) {
  const bounds = new THREE.Shape();
  const x = width / 2,
    z = depth / 2,
    r = 0.009;
  bounds.moveTo(-x + r, -z);
  bounds.lineTo(x - r, -z);
  bounds.quadraticCurveTo(x, -z, x, -z + r);
  bounds.lineTo(x, z - r);
  bounds.quadraticCurveTo(x, z, x - r, z);
  bounds.lineTo(-x + r, z);
  bounds.quadraticCurveTo(-x, z, -x, z - r);
  bounds.lineTo(-x, -z + r);
  bounds.quadraticCurveTo(-x, -z, -x + r, -z);
  return new THREE.BufferGeometry().setFromPoints(
    bounds.getPoints(3).map(({ x, y }) => new THREE.Vector3(x, 0, -y)),
  );
}

export function buildGemTrays(visuals: GemChipVisuals) {
  const group = new THREE.Group();
  const batches: THREE.InstancedMesh[] = [];
  GEM_CHIP_ORDER.forEach((kind, colorIndex) => {
    const x = kind === "wild" ? gems.wildX : gems.firstX + colorIndex * gems.pitch;
    const template = visuals.createChip(kind);
    template.updateMatrixWorld(true);
    // 宝石チップは溝の中で縦に立て、円盤の面をプレイヤー側（+z）へ向けて手前の壁から奥へ並べる。
    const scale = gems.chipScale;
    const pitch = scale * CHIP_THICKNESS_M;
    const frontZ = gems.z + gems.depth / 2 - gems.frontInset;
    const positions = Array.from(
      { length: gems.visibleChips },
      (_, i) =>
        new THREE.Vector3(x, gems.baseY + (scale * CHIP_DIAMETER_M) / 2, frontZ - (i + 1) * pitch),
    );
    template.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const batch = new THREE.InstancedMesh(node.geometry, node.material, positions.length);
      batch.userData.gemKind = kind;
      positions.forEach((position, i) => {
        const matrix = new THREE.Matrix4().compose(
          position,
          upright,
          new THREE.Vector3(scale, scale, scale),
        );
        batch.setMatrixAt(i, matrix.multiply(node.matrixWorld));
      });
      batch.computeBoundingSphere();
      batches.push(batch);
      group.add(batch);
    });
  });
  return { group, dispose: () => batches.forEach((batch) => batch.dispose()) };
}

export async function buildTableMarket(
  cardVisuals: CardVisuals,
  nobleVisuals: NobleVisuals,
  data: TableMarketData,
) {
  const root = new THREE.Group();
  const pickables = new THREE.Group();
  const frames = new THREE.Group();
  const cardOutline = frameGeometry(
    CARD_WIDTH * market.cardScale + 0.014,
    CARD_LENGTH * market.cardScale + 0.013,
  );
  const nobleOutline = frameGeometry(
    NOBLE_TILE_WIDTH * market.nobles.scale + 0.016,
    NOBLE_TILE_WIDTH * market.nobles.scale + 0.014,
  );
  const gold = new THREE.LineBasicMaterial({ color: "#c09554" });
  const selected = new THREE.LineBasicMaterial({ color: "#fff1bc" });
  const models: { object: THREE.Group; dispose: () => void }[] = [];
  root.add(frames, pickables);

  function slot(geometry: THREE.BufferGeometry, x: number, z: number, id?: string) {
    const frame = new THREE.LineLoop(geometry, gold);
    frame.position.set(x, 0.0012, z);
    frame.userData.tileId = id;
    frames.add(frame);
  }

  try {
    const artwork = await Promise.allSettled([
      ...market.rows.flatMap((row, index) =>
        Array.from({ length: row.count }, async (_, i) => {
          const x = market.deckX + (i + 1) * market.cardPitch;
          slot(cardOutline, x, row.z);
          const card = data.cards[index]?.[i];
          if (!card) return;
          const item = await cardVisuals.face(card);
          item.object.position.set(x, 0.00175, row.z);
          item.object.scale.setScalar(market.cardScale);
          item.object.userData.card = card;
          models.push(item);
          pickables.add(item.object);
        }),
      ),
      ...Array.from({ length: market.nobles.count }, async (_, i) => {
        const x = market.nobles.firstX + i * market.nobles.pitch;
        const noble = data.nobles[i];
        slot(nobleOutline, x, market.nobles.z, noble?.id);
        if (!noble) return;
        const item = await nobleVisuals.createTile(noble);
        item.object.position.set(x, 0.00175, market.nobles.z);
        item.object.scale.setScalar(market.nobles.scale);
        item.object.userData.noble = noble;
        models.push(item);
        pickables.add(item.object);
      }),
    ]);
    const failure = artwork.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
    for (const [index, level] of CARD_LEVELS.entries()) {
      const row = market.rows[index];
      slot(cardOutline, market.deckX, row.z);
      const deck = cardVisuals.deck(level, 10);
      deck.object.position.set(market.deckX, 0.00175, row.z);
      deck.object.scale.setScalar(market.cardScale);
      deck.object.userData.deckLevel = level;
      models.push(deck);
      pickables.add(deck.object);
    }
  } catch (error) {
    models.forEach((item) => item.dispose());
    cardOutline.dispose();
    nobleOutline.dispose();
    gold.dispose();
    selected.dispose();
    throw error;
  }

  return {
    root,
    pickables,
    highlightNoble(id: string | null) {
      for (const frame of frames.children) {
        if (frame instanceof THREE.LineLoop)
          frame.material = id && frame.userData.tileId === id ? selected : gold;
      }
    },
    dispose() {
      models.forEach((item) => item.dispose());
      cardOutline.dispose();
      nobleOutline.dispose();
      gold.dispose();
      selected.dispose();
    },
  };
}

export type TableMarket = Awaited<ReturnType<typeof buildTableMarket>>;
export type TableChipKind = GemChipKind | "coin";
