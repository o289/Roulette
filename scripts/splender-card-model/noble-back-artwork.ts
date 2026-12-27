import { makeCardCanvas } from "../../src/games/splender-roulette/card-artwork.ts";

export function drawNobleBack() {
  const { canvas, context } = makeCardCanvas({ width: 512, height: 512 });
  const { width, height } = canvas;
  const blue = context.createRadialGradient(256, 230, 34, 256, 230, 335);
  blue.addColorStop(0, "#224269");
  blue.addColorStop(1, "#07101f");
  context.fillStyle = blue;
  context.fillRect(0, 0, width, height);

  const foil = context.createLinearGradient(12, 0, width - 12, height);
  ["#8a4e21", "#fce3a7", "#9e622a", "#ffd487", "#855122"].forEach((color, i) =>
    foil.addColorStop(i / 4, color),
  );
  context.fillStyle = foil;
  context.strokeStyle = foil;

  for (const [inset, lineWidth] of [
    [12, 6],
    [24, 2],
    [35, 4],
  ]) {
    context.lineWidth = lineWidth;
    context.beginPath();
    context.roundRect(inset, inset, width - inset * 2, height - inset * 2, 34);
    context.stroke();
  }

  context.save();
  context.translate(256, 256);
  for (let step = 0; step < 4; step++) {
    context.save();
    context.rotate((step * Math.PI) / 2);
    context.beginPath();
    context.moveTo(0, -221);
    context.bezierCurveTo(32, -187, 70, -210, 93, -196);
    context.bezierCurveTo(67, -188, 44, -183, 35, -194);
    context.bezierCurveTo(18, -182, 8, -185, 0, -195);
    context.bezierCurveTo(-8, -185, -18, -182, -35, -194);
    context.bezierCurveTo(-44, -183, -67, -188, -93, -196);
    context.bezierCurveTo(-70, -210, -32, -187, 0, -221);
    context.fill();
    context.restore();
  }

  for (const side of [-1, 1]) {
    context.save();
    context.scale(side, 1);
    for (let leaf = 0; leaf < 7; leaf++) {
      context.save();
      context.translate(84 + Math.sin(leaf * 0.35) * 47, 105 - leaf * 25);
      context.rotate(0.7 - leaf * 0.2);
      context.beginPath();
      context.moveTo(0, 12);
      context.quadraticCurveTo(-16, -4, 0, -24);
      context.quadraticCurveTo(15, -4, 0, 12);
      context.fill();
      context.restore();
    }
    context.restore();
  }
  context.beginPath();
  context.moveTo(-60, -98);
  context.lineTo(-69, -125);
  context.lineTo(-41, -113);
  context.lineTo(-26, -143);
  context.lineTo(0, -121);
  context.lineTo(26, -143);
  context.lineTo(41, -113);
  context.lineTo(69, -125);
  context.lineTo(60, -98);
  context.closePath();
  context.fill();
  context.beginPath();
  context.moveTo(-69, -82);
  context.quadraticCurveTo(0, -92, 69, -82);
  context.lineTo(62, 34);
  context.quadraticCurveTo(51, 75, 0, 109);
  context.quadraticCurveTo(-51, 75, -62, 34);
  context.closePath();
  context.strokeStyle = foil;
  context.lineWidth = 6;
  context.stroke();
  context.beginPath();
  context.moveTo(0, -62);
  context.lineTo(40, 8);
  context.lineTo(0, 66);
  context.lineTo(-40, 8);
  context.closePath();
  context.fill();
  context.restore();
  return canvas;
}
