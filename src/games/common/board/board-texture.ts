import {
  ALL_JEWELS_ZONE,
  BOARD,
  boardBets,
  BOARD_TEXTURE_SIZE,
  COURTESY_ZONE,
  JEWELRY_FRAME_BOTTOM,
  type Rect,
  type RouletteBet,
  jewelCellRect,
  numberCellRect,
  zeroCells,
} from "../../../../shared/games/common/board/board-model.ts";
import {
  DEFAULT_ROULETTE_VARIANT,
  JEWEL_POCKETS,
  pocketColor,
  pocketLabel,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";
import {
  jewelryBetCategory,
  type JewelryBetCategory,
} from "../../../../shared/games/common/roulette-rules.ts";

export function createBoardTextureCanvas({
  printed = false,
  variant = DEFAULT_ROULETTE_VARIANT,
}: { printed?: boolean; variant?: RouletteVariant } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = BOARD_TEXTURE_SIZE.width;
  canvas.height = BOARD_TEXTURE_SIZE.height;
  drawBoardBase(canvas, printed, variant);
  return canvas;
}

export function drawBoardHighlight(
  canvas: HTMLCanvasElement,
  bet: RouletteBet | null,
  clear = true,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
) {
  const ctx = canvas.getContext("2d")!;
  const { width, height } = BOARD_TEXTURE_SIZE;
  if (clear) ctx.clearRect(0, 0, width, height);
  if (!bet) return;
  const covered: Rect[] = [];
  for (const { number, rect } of zeroCells(variant)) {
    if (bet.numbers.includes(number)) covered.push(rect);
  }
  for (const number of bet.numbers) {
    const rect = numberCellRect(number);
    if (rect) covered.push(rect);
  }
  if (bet.zone) covered.push(bet.zone);
  const unique = new Map(
    covered.map((rect) => [`${rect.x}:${rect.y}:${rect.width}:${rect.height}`, rect]),
  );
  for (const rect of unique.values()) {
    ctx.fillStyle = "rgba(255, 216, 139, .24)";
    ctx.fillRect(rect.x + 3, rect.y + 3, rect.width - 6, rect.height - 6);
    ctx.strokeStyle = "rgba(255, 224, 163, .98)";
    ctx.lineWidth = 8;
    ctx.strokeRect(rect.x + 4, rect.y + 4, rect.width - 8, rect.height - 8);
    ctx.strokeStyle = "rgba(255, 240, 208, .76)";
    ctx.lineWidth = 2;
    ctx.strokeRect(rect.x + 11, rect.y + 11, rect.width - 22, rect.height - 22);
  }
  ctx.save();
  ctx.translate(bet.anchor.x, bet.anchor.y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#f8e7bf";
  ctx.shadowColor = "#ffd37e";
  ctx.shadowBlur = 28;
  ctx.fillRect(-11, -11, 22, 22);
  ctx.restore();
}

export function drawBoardAvailability(
  canvas: HTMLCanvasElement,
  disabled: readonly JewelryBetCategory[],
  variant: RouletteVariant,
  dimmed: readonly RouletteBet[] = [],
) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, BOARD_TEXTURE_SIZE.width, BOARD_TEXTURE_SIZE.height);
  if (variant !== "jewelry" || (!disabled.length && !dimmed.length)) return;
  const blocked = new Set(disabled);
  ctx.save();
  ctx.fillStyle = "rgba(4, 5, 4, .70)";
  if (blocked.has("regular")) {
    const frameY = 8,
      frameBottom = JEWELRY_FRAME_BOTTOM;
    ctx.fillRect(BOARD.frame.x, frameY, BOARD.frame.width, frameBottom - frameY);
    ctx.globalCompositeOperation = "destination-out";
    for (const jewel of JEWEL_POCKETS) {
      const rect = jewelCellRect(jewel.after)!;
      ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
    }
    ctx.clearRect(
      ALL_JEWELS_ZONE.x,
      ALL_JEWELS_ZONE.y,
      ALL_JEWELS_ZONE.width,
      ALL_JEWELS_ZONE.height,
    );
  }
  ctx.globalCompositeOperation = "source-over";
  for (const jewel of JEWEL_POCKETS) {
    if (!blocked.has(jewelryBetCategory(`straight:${jewel.id}`))) continue;
    const rect = jewelCellRect(jewel.after)!;
    ctx.fillStyle = "rgba(4, 5, 4, .70)";
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  }
  if (blocked.has("all-jewels")) {
    ctx.fillStyle = "rgba(4, 5, 4, .70)";
    ctx.fillRect(
      ALL_JEWELS_ZONE.x,
      ALL_JEWELS_ZONE.y,
      ALL_JEWELS_ZONE.width,
      ALL_JEWELS_ZONE.height,
    );
  }
  // すでに種類で暗くしたマスは、二重に重ねない。
  if (!blocked.has("regular") && dimmed.length) {
    for (const { zone } of dimmed) if (zone) ctx.fillRect(zone.x, zone.y, zone.width, zone.height);
    // 0/00 はダースの帯に重なるが外側の賭けではないので、暗さを外す。
    ctx.clearRect(COURTESY_ZONE.x, COURTESY_ZONE.y, COURTESY_ZONE.width, COURTESY_ZONE.height);
  }
  ctx.restore();
}

export function drawBoardDebugOverlay(
  canvas: HTMLCanvasElement,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
) {
  const ctx = canvas.getContext("2d")!;
  const colors: Record<RouletteBet["type"], string> = {
    straight: "#438fff",
    split: "#ffd447",
    street: "#5ce38a",
    corner: "#d279ff",
    line: "#ff9c44",
    dozen: "#35d5d0",
    column: "#4db27b",
    outside: "#ff5f70",
    zeroSplit: "#b8fa46",
    zeroTrio: "#f56cc6",
    zeroFour: "#f4f1a0",
    courtesy: "#f4f1a0",
    jewelPool: "#e8bd62",
  };
  boardBets(variant).forEach((bet) => {
    const color = colors[bet.type];
    ctx.fillStyle = `${color}22`;
    ctx.strokeStyle = `${color}dd`;
    ctx.lineWidth = 5;
    bet.regions.forEach((rect) => {
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      ctx.strokeRect(rect.x + 2.5, rect.y + 2.5, rect.width - 5, rect.height - 5);
    });
    ctx.save();
    ctx.translate(bet.anchor.x, bet.anchor.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = color;
    ctx.fillRect(-10, -10, 20, 20);
    ctx.restore();
  });
}

function drawBoardBase(canvas: HTMLCanvasElement, printed: boolean, variant: RouletteVariant) {
  const ctx = canvas.getContext("2d")!,
    { width, height } = BOARD_TEXTURE_SIZE;
  if (!printed) {
    const felt = ctx.createLinearGradient(0, 0, width, height);
    felt.addColorStop(0, "#0a3427");
    felt.addColorStop(0.48, "#06402d");
    felt.addColorStop(1, "#092f23");
    ctx.fillStyle = felt;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = ctx.createPattern(makeFeltTexture(), "repeat")!;
    ctx.globalAlpha = 0.32;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    const edgeShade = ctx.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.12,
      width / 2,
      height / 2,
      width * 0.72,
    );
    edgeShade.addColorStop(0, "rgba(0,0,0,0)");
    edgeShade.addColorStop(1, "rgba(0,0,0,.32)");
    ctx.fillStyle = edgeShade;
    ctx.fillRect(0, 0, width, height);

    // 温かみのある色を重ね、くぼんだ真鍮の外枠と細い内側の飾り線を描く。
    const frameY = variant === "jewelry" ? 4 : 74;
    const frameBottom =
      variant === "jewelry" ? JEWELRY_FRAME_BOTTOM : BOARD.frame.y + BOARD.frame.height;
    roundedRect(ctx, 84, frameY, 3032, frameBottom - frameY, 40);
    ctx.fillStyle = "#092e22";
    ctx.fill();
    ctx.lineWidth = 15;
    ctx.strokeStyle = goldGradient(ctx, 74, frameBottom);
    ctx.stroke();
    const innerTop = variant === "jewelry" ? 10 : 95;
    const innerBottom = variant === "jewelry" ? 1358 : 1305;
    roundedRect(ctx, 105, innerTop, 2990, innerBottom - innerTop, 29);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255,224,153,.72)";
    ctx.stroke();
    roundedRect(ctx, 120, innerTop + 15, 2960, innerBottom - innerTop - 30, 24);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(117,76,31,.85)";
    ctx.stroke();
    if (variant !== "jewelry") drawOrnament(ctx, width / 2, 126, 1);
    drawOrnament(ctx, width / 2, variant === "jewelry" ? 1373 : 1280, -1);
  }

  for (const { number, rect } of zeroCells(variant)) drawNumberCell(ctx, rect, number, printed);
  const cellH = BOARD.rowHeight,
    cellW = BOARD.cellWidth;
  for (let col = 0; col < 12; col++)
    for (let row = 0; row < 3; row++) {
      const number = row === 0 ? col * 3 + 3 : row === 1 ? col * 3 + 2 : col * 3 + 1;
      const rect = {
        x: BOARD.numbers.x + col * cellW,
        y: BOARD.numbers.y + row * cellH,
        width: cellW,
        height: cellH,
      };
      drawNumberCell(ctx, rect, number, printed);
    }
  for (let row = 0; row < 3; row++) {
    const rect = {
      x: BOARD.payout.x,
      y: BOARD.payout.y + row * cellH,
      width: BOARD.payout.width,
      height: cellH,
    };
    drawRectCell(ctx, rect, "#0b3d2b", true, printed);
    ctx.fillStyle = "#f3e1b9";
    ctx.font = "italic 51px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("2 to 1", rect.x + rect.width / 2, rect.y + rect.height / 2);
  }
  for (let i = 0; i < 3; i++) {
    const rect = {
      x: BOARD.dozens.x + i * 800,
      y: BOARD.dozens.y,
      width: 800,
      height: BOARD.dozens.height,
    };
    drawRectCell(ctx, rect, "#0b422f", true, printed);
    ctx.fillStyle = "#f4e1b5";
    ctx.font = "italic 60px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `${["1st", "2nd", "3rd"][i]} 12`,
      rect.x + rect.width / 2,
      rect.y + rect.height / 2 + 2,
    );
  }
  const courtesy = boardBets(variant).find((bet) => bet.type === "courtesy");
  if (courtesy?.zone) {
    const { x, y, width, height } = courtesy.zone;
    drawRectCell(ctx, courtesy.zone, "#1a6243", false, printed);
    ctx.fillStyle = "#f8f0dc";
    ctx.font = "bold 58px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(courtesy.label, x + width / 2, y + height / 2);
  }
  if (variant === "jewelry") {
    drawJewelBand(ctx, printed);
    drawAllJewelsCell(ctx, printed);
  }
  const outsideLabels = ["1 to 18", "EVEN", "RED", "BLACK", "ODD", "19 to 36"];
  outsideLabels.forEach((label, i) => {
    const rect = {
      x: BOARD.outside.x + i * 400,
      y: BOARD.outside.y,
      width: 400,
      height: BOARD.outside.height,
    };
    drawRectCell(ctx, rect, "#0a3b2b", true, printed);
    if (label === "RED" || label === "BLACK")
      drawDiamond(
        ctx,
        rect.x + rect.width / 2,
        rect.y + rect.height / 2,
        label === "RED" ? "#9e1515" : "#0d1110",
        printed,
      );
    else {
      ctx.fillStyle = "#f4e1b5";
      ctx.font = "italic 47px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, rect.x + rect.width / 2, rect.y + rect.height / 2);
    }
  });
  if (!printed) {
    ctx.lineWidth = 4;
    ctx.strokeStyle = goldGradient(ctx, 130, 1270);
    ctx.beginPath();
    if (variant !== "jewelry") {
      ctx.moveTo(148, 133);
      ctx.lineTo(width - 148, 133);
      ctx.moveTo(148, 1267);
      ctx.lineTo(width - 148, 1267);
      ctx.stroke();
    }
  }
}

function drawAllJewelsCell(ctx: CanvasRenderingContext2D, printed: boolean) {
  drawRectCell(ctx, ALL_JEWELS_ZONE, "#aa772c", false, printed);
  const centerX = ALL_JEWELS_ZONE.x + ALL_JEWELS_ZONE.width / 2;
  const centerY = ALL_JEWELS_ZONE.y + ALL_JEWELS_ZONE.height / 2;
  const radius = 53;
  JEWEL_POCKETS.forEach((jewel, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 3;
    drawGemImage(
      ctx,
      centerX + Math.cos(angle) * radius,
      centerY + Math.sin(angle) * radius,
      20,
      jewel.color,
    );
  });
  ctx.save();
  ctx.fillStyle = "#fff0cf";
  ctx.font = "italic bold 18px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "#3d2109";
  ctx.shadowBlur = 5;
  ctx.fillText("ALL", centerX, centerY);
  ctx.restore();
}

function drawJewelBand(ctx: CanvasRenderingContext2D, printed: boolean) {
  JEWEL_POCKETS.forEach((jewel) => {
    const rect = jewelCellRect(jewel.after)!;
    drawRectCell(ctx, rect, "#aa772c", false, printed);
    drawGemImage(ctx, rect.x + rect.width / 2, rect.y + rect.height / 2, 43, jewel.color);
  });
}

export function drawGemImage(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
) {
  const points = [
    [cx - radius * 0.72, cy - radius * 0.34],
    [cx - radius * 0.42, cy - radius * 0.78],
    [cx + radius * 0.42, cy - radius * 0.78],
    [cx + radius * 0.72, cy - radius * 0.34],
    [cx + radius * 0.48, cy + radius * 0.62],
    [cx, cy + radius],
    [cx - radius * 0.48, cy + radius * 0.62],
  ];
  const facets = [
    { ids: [0, 1, 2, 3], shade: 1.28 },
    { ids: [0, 3, 4, 5, 6], shade: 0.6 },
    { ids: [0, 1, 5, 6], shade: 0.9 },
    { ids: [1, 2, 5], shade: 1.52 },
    { ids: [2, 3, 5], shade: 1.14 },
    { ids: [3, 4, 5], shade: 0.76 },
  ];
  ctx.save();
  ctx.lineJoin = "round";
  facets.forEach(({ ids, shade }) => {
    ctx.beginPath();
    ids.forEach((id, index) =>
      index ? ctx.lineTo(points[id][0], points[id][1]) : ctx.moveTo(points[id][0], points[id][1]),
    );
    ctx.closePath();
    ctx.fillStyle = shadeHex(color, shade);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.30)";
    ctx.lineWidth = 2;
    ctx.stroke();
  });
  ctx.restore();
}

function shadeHex(hex: string, factor: number) {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) =>
    Math.max(0, Math.min(255, Math.round(((value >> shift) & 255) * factor)));
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
}

function drawNumberCell(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  number: number,
  printed: boolean,
) {
  const color =
    { green: "#1a6243", red: "#911d18", black: "#101514" }[
      pocketColor(number) as "green" | "red" | "black"
    ] ?? "#101514";
  drawRectCell(ctx, rect, color, false, printed);
  ctx.save();
  ctx.fillStyle = "#f8f0dc";
  ctx.font = 'bold 101px Georgia, "Times New Roman", serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "#fff0cc";
  ctx.shadowBlur = printed ? 0 : 3;
  ctx.fillText(pocketLabel(number), rect.x + rect.width / 2, rect.y + rect.height / 2 + 1);
  ctx.restore();
}

const PRINTED_GOLD = "#d5b678";
function drawRectCell(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  base: string,
  greenCell: boolean,
  printed: boolean,
) {
  if (printed) {
    if (!greenCell) {
      ctx.fillStyle = base;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    }
    ctx.strokeStyle = PRINTED_GOLD;
    ctx.lineWidth = 6;
    ctx.strokeRect(rect.x + 3, rect.y + 3, rect.width - 6, rect.height - 6);
    return;
  }
  const gradient = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.height);
  gradient.addColorStop(0, greenCell ? "#13583d" : base);
  gradient.addColorStop(0.55, base);
  gradient.addColorStop(1, greenCell ? "#093622" : "#101211");
  ctx.fillStyle = gradient;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.lineWidth = 5;
  ctx.strokeStyle = goldGradient(ctx, rect.y, rect.y + rect.height);
  ctx.strokeRect(rect.x + 2.5, rect.y + 2.5, rect.width - 5, rect.height - 5);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(255,226,166,.52)";
  ctx.strokeRect(rect.x + 9, rect.y + 9, rect.width - 18, rect.height - 18);
}
function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string,
  printed: boolean,
) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - 46);
  ctx.lineTo(cx + 92, cy);
  ctx.lineTo(cx, cy + 46);
  ctx.lineTo(cx - 92, cy);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = printed ? PRINTED_GOLD : "#d4a751";
  ctx.stroke();
  if (printed) {
    ctx.restore();
    return;
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#f6d789";
  ctx.beginPath();
  ctx.moveTo(cx, cy - 35);
  ctx.lineTo(cx + 70, cy);
  ctx.lineTo(cx, cy + 35);
  ctx.lineTo(cx - 70, cy);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}
function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}
function goldGradient(ctx: CanvasRenderingContext2D, y0: number, y1: number) {
  const gradient = ctx.createLinearGradient(0, y0, 0, y1);
  gradient.addColorStop(0, "#f4d894");
  gradient.addColorStop(0.24, "#a87128");
  gradient.addColorStop(0.5, "#ffedbb");
  gradient.addColorStop(0.73, "#95621e");
  gradient.addColorStop(1, "#e2bb69");
  return gradient;
}
function drawOrnament(ctx: CanvasRenderingContext2D, x: number, y: number, direction: 1 | -1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, direction);
  ctx.strokeStyle = "rgba(226,186,99,.92)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-280, 0);
  ctx.bezierCurveTo(-120, 0, -116, -28, -53, -8);
  ctx.bezierCurveTo(-22, 3, -28, 18, 0, 21);
  ctx.bezierCurveTo(28, 18, 22, 3, 53, -8);
  ctx.bezierCurveTo(116, -28, 120, 0, 280, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-50, -4, 17, 0, Math.PI * 2);
  ctx.arc(50, -4, 17, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -31);
  ctx.lineTo(13, -8);
  ctx.lineTo(0, 18);
  ctx.lineTo(-13, -8);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}
function makeFeltTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!,
    image = ctx.createImageData(256, 256);
  let state = 74689;
  for (let i = 0; i < 256 * 256; i++) {
    state = (1664525 * state + 1013904223) >>> 0;
    const shade = 9 + ((state >>> 24) % 30),
      offset = i * 4;
    image.data[offset] = 4;
    image.data[offset + 1] = shade;
    image.data[offset + 2] = 19;
    image.data[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  for (let i = 0; i < 1200; i++) {
    const x = (i * 71) % 256,
      y = (i * 127) % 256;
    ctx.strokeStyle = i % 2 ? "rgba(152,189,151,.035)" : "rgba(0,8,4,.08)";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (i % 9) - 4, y + 4 + (i % 8));
    ctx.stroke();
  }
  return canvas;
}
