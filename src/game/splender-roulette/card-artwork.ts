import { GEM_CHIP_KINDS, GEM_CHIP_ORDER, type GemChipKind } from "./gem-chip.ts";

export const CARD_LEVELS = [1, 2, 3] as const;
export type CardLevel = (typeof CARD_LEVELS)[number];
export type CardGemKind = Exclude<GemChipKind, "wild">;
export const CARD_GEM_ORDER = GEM_CHIP_ORDER.filter((kind): kind is CardGemKind => kind !== "wild");
export const CARD_ART_SIZE = { width: 504, height: 704 };
const CARD_ART = {
  1: ["mine", "river", "quarry"],
  2: ["workshop", "harbor", "market"],
  3: ["palace", "treasury", "city"],
} as const satisfies Record<CardLevel, readonly string[]>;

export type CardFace = Readonly<{
  id: string;
  level: CardLevel;
  points: number;
  discount: CardGemKind;
  gemCost: Readonly<Partial<Record<CardGemKind, number>>>;
  coinCost: number;
  artwork?: string;
}>;

export function gemImageUrl(kind: GemChipKind) {
  return `/splender-roulette/gems/${kind}.png`;
}

export function cardBackgroundUrl(card: CardFace) {
  const choices: readonly string[] = CARD_ART[card.level];
  let seed = 0;
  for (const character of card.id) seed = (Math.imul(seed, 31) + character.codePointAt(0)!) >>> 0;
  const match =
    card.artwork && choices.includes(card.artwork) ? card.artwork : choices[seed % choices.length];
  return `/splender-roulette/cards/level-${card.level}/${match}.webp`;
}

export function cardBackUrl(level: CardLevel) {
  return `/splender-roulette/cards/back-${level}.webp`;
}

const decodedImages = new Map<string, Promise<HTMLImageElement>>();

export function loadCardImage(url: string) {
  const cached = decodedImages.get(url);
  if (cached) return cached;
  const image = new Image();
  image.src = url;
  const decoded = image
    .decode()
    .then(() => image)
    .catch((error: unknown) => {
      decodedImages.delete(url);
      throw error;
    });
  decodedImages.set(url, decoded);
  return decoded;
}

export function makeCardCanvas(size: { width: number; height: number } = CARD_ART_SIZE) {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Card canvas unavailable");
  return { canvas, context };
}

export function drawCover(context: CanvasRenderingContext2D, image: HTMLImageElement) {
  const { width, height } = context.canvas;
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * scale,
    h = image.naturalHeight * scale;
  context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}

function circle(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
}

function drawCost(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  amount: number,
  kind: CardGemKind,
  icon: HTMLImageElement,
) {
  const text = amount.toString();
  circle(context, x, y, 34);
  context.fillStyle = GEM_CHIP_KINDS[kind].backing;
  context.fill();
  context.strokeStyle = "#eee0b4";
  context.lineWidth = 2.7;
  context.stroke();
  context.font = `600 ${text.length > 3 ? 24 : 34}px Georgia, serif`;
  context.fillStyle = "#fff6e5";
  context.textAlign = "center";
  context.fillText(text, x, y, 59);
  context.drawImage(icon, x + 31, y - 34, 68, 68);
}

export function drawVictoryPoints(
  context: CanvasRenderingContext2D,
  points: number,
  x: number,
  y: number,
) {
  if (points <= 0) return;
  context.textBaseline = "middle";
  context.font = "italic 700 84px Georgia, serif";
  context.textAlign = "left";
  context.lineJoin = "round";
  context.strokeStyle = "#311913";
  context.lineWidth = 5;
  context.strokeText(String(points), x, y);
  context.fillStyle = "#fff5dc";
  context.fillText(String(points), x, y);
}

export async function drawCardFront(card: CardFace) {
  const kindCosts = CARD_GEM_ORDER.flatMap((kind) => {
    const amount = card.gemCost[kind] ?? 0;
    return amount > 0 ? [{ kind, amount }] : [];
  });
  const [artwork, discount, ...costImages] = await Promise.all([
    loadCardImage(cardBackgroundUrl(card)),
    loadCardImage(gemImageUrl(card.discount)),
    ...kindCosts.map(({ kind }) => loadCardImage(gemImageUrl(kind))),
  ]);
  const { canvas, context } = makeCardCanvas();
  const { width, height } = CARD_ART_SIZE;
  drawCover(context, artwork);

  const shade = context.createLinearGradient(0, 0, width * 0.6, 0);
  shade.addColorStop(0, "#160c07b7");
  shade.addColorStop(1, "#160c0700");
  context.fillStyle = shade;
  context.fillRect(0, 116, width, height - 116);

  const brass = context.createLinearGradient(0, 0, width, 142);
  brass.addColorStop(0, "#efdfb7ed");
  brass.addColorStop(0.53, "#b18e61d6");
  brass.addColorStop(1, "#d9bc88e8");
  context.fillStyle = brass;
  context.fillRect(0, 0, width, 120);
  context.strokeStyle = "#f9d7a1";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(0, 120);
  context.lineTo(width, 120);
  context.stroke();

  context.textBaseline = "middle";
  drawVictoryPoints(context, card.points, 29, 67);
  context.drawImage(discount, 376, 2, 119, 119);

  const lastGemRow = height - 104;
  kindCosts.forEach(({ kind, amount }, index) => {
    const y = lastGemRow - (kindCosts.length - 1 - index) * 77;
    drawCost(context, 52, y, amount, kind, costImages[index]);
  });

  const coinText = card.coinCost.toLocaleString("ja-JP");
  context.font = "700 28px Georgia, serif";
  context.textAlign = "left";
  const coinWidth = context.measureText(coinText).width + 68;
  context.beginPath();
  context.roundRect(18, height - 56, coinWidth, 41, 19);
  context.fillStyle = "#251709ed";
  context.fill();
  context.strokeStyle = "#e0b36d";
  context.lineWidth = 2;
  context.stroke();
  circle(context, 40, height - 35, 12);
  context.fillStyle = "#cc9040";
  context.fill();
  context.strokeStyle = "#ffe1a2";
  context.stroke();
  circle(context, 40, height - 35, 7.5);
  context.strokeStyle = "#805420";
  context.stroke();
  context.fillStyle = "#ffe8b1";
  context.fillText(coinText, 58, height - 34);

  context.beginPath();
  context.roundRect(5, 5, width - 10, height - 10, 23);
  context.lineWidth = 4;
  context.strokeStyle = "#e7c28f";
  context.stroke();
  return canvas;
}
