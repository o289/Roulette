import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import test from "node:test";
import * as THREE from "three";
import {
  BOARD_METERS,
  numberCellRect,
  zeroCells,
  jewelCellRect,
  type Rect,
} from "../../src/game/board/board-model.ts";
import { publicBluff, type BluffRound } from "../../server/core/game-modes/bluff/round.ts";
import { DOUBLE_ZERO, type RouletteVariant } from "../../shared/roulette.ts";

// 盤の部品は、Nodeが型を取り除くだけでは読めない書き方を含むので、変換してから読み込む。
registerHooks({
  load(url, context, nextLoad) {
    if (!url.includes("/src/") || !url.endsWith(".ts")) return nextLoad(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), "utf8"), { mode: "transform" });
    return { format: "module", source, shortCircuit: true };
  },
});
const { RouletteBoardComponent } = await import("../../src/game/board/board-component.ts");

type Stroke = Rect & { color: string };

/** 描画の代わりに、盤に重ねた「枠線」を記録するキャンバス。全面を消すと記録も消える。 */
function fakeCanvas() {
  const strokes: Stroke[] = [];
  const state: Record<string | symbol, unknown> = {};
  const context = new Proxy(state, {
    get(target, key) {
      if (key === "strokeRect")
        return (x: number, y: number, width: number, height: number) =>
          strokes.push({ x, y, width, height, color: String(target.strokeStyle) });
      if (key === "clearRect") return () => (strokes.length = 0);
      return key in target ? target[key] : () => {};
    },
  });
  return { strokes, width: 0, height: 0, getContext: () => context };
}

/** 濃赤〜赤の色か(当選番号の光の縁)。 */
function isRed(color: string) {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  const parts = hex
    ? hex.slice(1).map((part) => parseInt(part, 16))
    : (color.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const [r = 0, g = 0, b = 0] = parts;
  return r > 100 && g < 100 && b < 120;
}

/** 盤を作る。盤は画面の 1550×678 の範囲に、真上から見た形で映る。 */
function setup(variant: RouletteVariant = "european") {
  const canvases: ReturnType<typeof fakeCanvas>[] = [];
  Object.assign(globalThis, {
    document: {
      createElement: () => {
        const canvas = fakeCanvas();
        canvases.push(canvas);
        return canvas;
      },
    },
  });
  const camera = new THREE.OrthographicCamera(
    -BOARD_METERS.width / 2,
    BOARD_METERS.width / 2,
    BOARD_METERS.height / 2,
    -BOARD_METERS.height / 2,
    0.1,
    10,
  );
  camera.position.set(0, 1, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const board = new RouletteBoardComponent({
    camera,
    canvas: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1550, height: 678 }),
    } as HTMLCanvasElement,
    chipFactory: {
      createStack: () => new THREE.Group(),
      replaceStack: () => {},
      createLayout: () => new THREE.Group(),
      replaceLayout: () => {},
      dispose: () => {},
    },
    bindPointerHandlers: false,
    printOnFelt: true,
    variant,
  });
  const overlay = canvases[0]!;
  /** 赤い枠が描かれているマス。 */
  const glows = (cell: Rect) =>
    overlay.strokes.some(
      (s) =>
        isRed(s.color) &&
        Math.abs(s.x - cell.x) <= 12 &&
        Math.abs(s.y - cell.y) <= 12 &&
        Math.abs(s.width - cell.width) <= 24 &&
        Math.abs(s.height - cell.height) <= 24,
    );
  return { board, overlay, glows };
}

const cellOf = (number: number) => numberCellRect(number)!;
const zeroOf = (number: number) =>
  zeroCells("american").find((cell) => cell.number === number)!.rect;

test("うそつきのBET中は、当選番号のマスの周りに濃赤の光が描かれる", () => {
  const { board, glows } = setup();
  board.setSecretPocket(17);
  assert.equal(glows(cellOf(17)), true);
  assert.equal(glows(cellOf(20)), false);
});

test("当選番号を知らない人と、BET中でない時は、光が描かれない", async () => {
  const { secretPocket } = await import("../../src/game/state/secret-pocket.ts");
  const round = { since: 0, liar: "red", spin: { seed: 1, pocket: 17 } } as BluffRound;
  assert.equal(secretPocket(publicBluff(round, "open", "red", true)), 17);
  assert.equal(secretPocket(publicBluff(round, "open", "blue", true)), null);
  assert.equal(secretPocket(publicBluff(round, "bluffRole", "red", true)), null);
  assert.equal(secretPocket(publicBluff(round, "spinning", "red", true)), null);
  const { board, overlay } = setup();
  board.setSecretPocket(17);
  board.setSecretPocket(null);
  assert.equal(overlay.strokes.filter((s) => isRed(s.color)).length, 0);
});

test("コインを選んで盤をなぞっても、当選番号の光は消えない", () => {
  const { board, glows } = setup();
  board.setSecretPocket(17);
  board.beginDrag("red", undefined, false);
  const other = cellOf(5);
  const bet = board.previewAt(
    ((other.x + other.width / 2) / 3200) * 1550,
    ((other.y + other.height / 2) / 1400) * 678,
  );
  assert.equal(bet?.id, "straight:5");
  assert.equal(glows(cellOf(17)), true);
});

test("アメリカンの盤では、当選番号の0と00がそれぞれのマスで光る", () => {
  const { board, glows } = setup("american");
  board.setSecretPocket(0);
  assert.equal(glows(zeroOf(0)), true);
  assert.equal(glows(zeroOf(DOUBLE_ZERO)), false);
  board.setSecretPocket(DOUBLE_ZERO);
  assert.equal(glows(zeroOf(DOUBLE_ZERO)), true);
  assert.equal(glows(zeroOf(0)), false);
});

test("宝石の盤で宝石が当選番号の時は、その宝石のマスが光る", () => {
  const { board, glows } = setup("jewelry");
  board.setSecretPocket(38); // Ruby(12の上の宝石のマス)
  assert.equal(glows(jewelCellRect(12)!), true);
  assert.equal(glows(cellOf(12)), false);
});
