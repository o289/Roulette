import {
  drawCover,
  drawVictoryPoints,
  gemImageUrl,
  loadCardImage,
  makeCardCanvas,
  type CardGemKind,
} from "./card-artwork.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";

export const NOBLE_TILE_WIDTH = 0.055;
export const NOBLE_TILE_THICKNESS = 0.0024;
export const NOBLE_PORTRAITS = [
  "king",
  "queen",
  "duchess",
  "count",
  "princess",
  "knight",
  "merchant",
  "prince",
] as const;
export type NoblePortrait = (typeof NOBLE_PORTRAITS)[number];
export const NOBLE_PORTRAIT_LABELS: Record<NoblePortrait, string> = {
  king: "国王",
  queen: "女王",
  duchess: "公爵夫人",
  count: "伯爵",
  princess: "王女",
  knight: "騎士",
  merchant: "女商人",
  prince: "王子",
};

export type NobleRequirement = Readonly<{ kind: CardGemKind; cards: number }>;
export type NobleFace = Readonly<{
  id: string;
  portrait: NoblePortrait;
  points: number;
  requirements: readonly NobleRequirement[];
}>;

export function noblePortraitUrl(portrait: NoblePortrait) {
  return `/splender-roulette/nobles/portraits/${portrait}.webp`;
}

export function nobleBackUrl() {
  return "/splender-roulette/nobles/back.webp";
}

/** Deal portraits once, without replacement. The caller retains each portrait ID with its tile. */
export function allocateNoblePortraits(
  count: number,
  random: () => number,
): readonly NoblePortrait[] {
  if (!Number.isInteger(count) || count < 0 || count > NOBLE_PORTRAITS.length)
    throw new RangeError("Invalid portrait count");
  const choices: NoblePortrait[] = [...NOBLE_PORTRAITS];
  return Array.from(
    { length: count },
    () => choices.splice(Math.floor(random() * choices.length), 1)[0],
  );
}

export async function drawNobleFront(tile: NobleFace) {
  const [portrait, ...icons] = await Promise.all([
    loadCardImage(noblePortraitUrl(tile.portrait)),
    ...tile.requirements.map(({ kind }) => loadCardImage(gemImageUrl(kind))),
  ]);
  const { canvas, context } = makeCardCanvas({ width: 512, height: 512 });
  const { width, height } = canvas;
  drawCover(context, portrait);

  const parchment = context.createLinearGradient(0, 0, 207, 0);
  parchment.addColorStop(0, "#e6d0a5ee");
  parchment.addColorStop(0.73, "#c3a27dd9");
  parchment.addColorStop(1, "#7b503000");
  context.fillStyle = parchment;
  context.fillRect(0, 0, 207, height);
  drawVictoryPoints(context, tile.points, 29, 75);

  context.textBaseline = "middle";
  context.textAlign = "center";
  context.lineWidth = 3;
  context.font = "italic 700 52px Georgia, serif";
  const yFirst = 212 - (tile.requirements.length - 2) * 28;
  tile.requirements.forEach(({ kind, cards }, index) => {
    const y = yFirst + index * 103;
    context.beginPath();
    context.roundRect(24, y, 100, 76, 12);
    context.fillStyle = GEM_CHIP_KINDS[kind].backing;
    context.fill();
    context.strokeStyle = "#f4dcb0";
    context.stroke();
    context.fillStyle = "#fff4da";
    context.fillText(String(cards), 67, y + 40);
    context.drawImage(icons[index], 102, y + 6, 68, 68);
  });

  context.font = "600 16px sans-serif";
  context.textAlign = "left";
  context.fillStyle = "#321f15";
  context.fillText("所有カード", 25, yFirst - 27);

  context.beginPath();
  context.roundRect(6, 6, width - 12, height - 12, 33);
  context.strokeStyle = "#edcf96";
  context.lineWidth = 5;
  context.stroke();
  return canvas;
}
