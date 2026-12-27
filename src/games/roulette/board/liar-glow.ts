import { jewelPocket, type RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import {
  jewelCellRect,
  numberCellRect,
  zeroCells,
} from "../../../../shared/games/common/board/board-model.ts";

/** 光の色と大きさ(盤の絵の座標)。 */
const GLOW = {
  layers: [
    [150, "rgb(150, 0, 28)"],
    [90, "rgb(178, 8, 36)"],
    [40, "rgb(200, 16, 46)"],
  ],
  edge: { color: "#8e0b21", width: 16 },
  rim: { color: "#ff4d63", width: 7 },
} as const;

function pocketRect(pocket: number, variant: RouletteVariant) {
  const jewel = jewelPocket(pocket);
  if (jewel) return jewelCellRect(jewel.after);
  return zeroCells(variant).find((cell) => cell.number === pocket)?.rect ?? numberCellRect(pocket);
}

/** 当選番号のマスの周りを濃赤に光らせる。マスの中には光を重ねないので、番号は読める。 */
export function drawLiarGlow(canvas: HTMLCanvasElement, pocket: number, variant: RouletteVariant) {
  const rect = pocketRect(pocket, variant);
  if (!rect) return;
  const ctx = canvas.getContext("2d")!;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, canvas.width, canvas.height);
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip("evenodd");
  ctx.fillStyle = "#000";
  for (const [blur, color] of GLOW.layers) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  }
  ctx.restore();
  for (const { color, width } of [GLOW.edge, GLOW.rim]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.strokeRect(rect.x + 2, rect.y + 2, rect.width - 4, rect.height - 4);
  }
}
