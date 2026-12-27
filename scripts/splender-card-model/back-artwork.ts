import { CARD_ART_SIZE } from "../../src/games/splender-roulette/card-artwork.ts";
import type { CardLevel } from "../../shared/games/splender-roulette/card-face.ts";

const BACK_COLORS = {
  1: { light: "#236049", dark: "#061e19" },
  2: { light: "#895722", dark: "#30200e" },
  3: { light: "#264e80", dark: "#091929" },
} satisfies Record<CardLevel, { light: string; dark: string }>;

/** Original card-back engraving reused for each level's illustration. */
export function drawCardBack(level: CardLevel) {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_ART_SIZE.width;
  canvas.height = CARD_ART_SIZE.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Card canvas unavailable");
  const { width, height } = CARD_ART_SIZE;
  const center = { x: width / 2, y: height / 2 };
  const colors = BACK_COLORS[level];
  const field = context.createRadialGradient(
    center.x,
    center.y,
    30,
    center.x,
    center.y,
    height * 0.66,
  );
  field.addColorStop(0, colors.light);
  field.addColorStop(1, colors.dark);
  context.fillStyle = field;
  context.fillRect(0, 0, width, height);

  context.save();
  context.beginPath();
  context.roundRect(26, 26, width - 52, height - 52, 46);
  context.clip();
  context.strokeStyle = "#efc48830";
  context.lineWidth = 1.4;
  for (let y = 4; y < height + 42; y += 42) {
    for (let x = -14 + (y % 84 === 4 ? 0 : 22); x < width + 42; x += 46) {
      context.beginPath();
      context.moveTo(x, y - 19);
      context.quadraticCurveTo(x + 10, y - 11, x + 19, y);
      context.quadraticCurveTo(x + 10, y + 11, x, y + 19);
      context.quadraticCurveTo(x - 10, y + 11, x - 19, y);
      context.quadraticCurveTo(x - 10, y - 11, x, y - 19);
      context.stroke();
    }
  }
  context.restore();

  const foil = context.createLinearGradient(0, 0, width, height);
  ["#9b6023", "#ffe9b2", "#bb7837", "#ffdc93", "#84511f"].forEach((color, i) =>
    foil.addColorStop(i / 4, color),
  );
  context.strokeStyle = foil;
  for (const [inset, stroke] of [
    [8, 5],
    [18, 2],
    [31, 3],
  ]) {
    context.lineWidth = stroke;
    context.beginPath();
    context.roundRect(inset, inset, width - inset * 2, height - inset * 2, 43 - inset / 4);
    context.stroke();
  }

  for (const [x, dx] of [
    [35, 1],
    [width - 35, -1],
  ]) {
    for (const [y, dy] of [
      [35, 1],
      [height - 35, -1],
    ]) {
      context.save();
      context.translate(x, y);
      context.scale(dx, dy);
      context.beginPath();
      context.moveTo(4, 101);
      context.bezierCurveTo(48, 44, 6, 25, 83, 9);
      context.bezierCurveTo(49, -3, 39, 28, 29, 38);
      context.bezierCurveTo(19, 27, 18, 11, 8, 11);
      context.bezierCurveTo(3, 28, 36, 53, 4, 101);
      context.fillStyle = foil;
      context.fill();
      context.restore();
    }
  }

  for (const [x, y] of [
    [center.x, 92],
    [center.x, height - 92],
  ]) {
    context.beginPath();
    context.moveTo(x, y - 19);
    context.lineTo(x + 12, y);
    context.lineTo(x, y + 19);
    context.lineTo(x - 12, y);
    context.closePath();
    context.fillStyle = foil;
    context.fill();
  }

  context.beginPath();
  for (let step = 0; step < 96; step++) {
    const alpha = (step * 2 * Math.PI) / 96;
    const radius = 122 + 9 * Math.cos(alpha * 4) + 5 * Math.cos(alpha * 12);
    const x = center.x + radius * Math.cos(alpha);
    const y = center.y + radius * Math.sin(alpha) * 1.04;
    if (step === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.fillStyle = colors.dark;
  context.fill();
  context.lineWidth = 4;
  context.stroke();

  context.save();
  context.translate(center.x, center.y - 11);
  context.fillStyle = foil;
  context.beginPath();
  context.moveTo(0, -67);
  context.bezierCurveTo(40, -38, 19, -12, 0, 25);
  context.bezierCurveTo(-19, -12, -40, -38, 0, -67);
  context.fill();
  for (const side of [-1, 1]) {
    context.save();
    context.scale(side, 1);
    context.beginPath();
    context.moveTo(3, 27);
    context.bezierCurveTo(20, -20, 43, -27, 55, -11);
    context.bezierCurveTo(70, 12, 43, 37, 31, 21);
    context.bezierCurveTo(55, 24, 48, -8, 27, 4);
    context.bezierCurveTo(18, 9, 12, 22, 8, 33);
    context.closePath();
    context.fill();
    context.restore();
  }
  context.beginPath();
  context.roundRect(-24, 24, 48, 7, 3);
  context.fill();
  context.beginPath();
  context.moveTo(-16, 32);
  context.quadraticCurveTo(0, 42, 16, 32);
  context.quadraticCurveTo(12, 48, 0, 52);
  context.quadraticCurveTo(-12, 48, -16, 32);
  context.fill();
  context.restore();
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.fillStyle = foil;
  context.font = "600 27px Georgia, serif";
  context.fillText(`Lv ${level}`, center.x, center.y + 54);
  return canvas;
}
