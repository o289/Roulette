import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  canAddBet,
  emptyBalance,
  type Bet,
} from "../../server/core/games/splender-roulette/betting.ts";
import {
  isOutsideBet,
  type SplenderAsset,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import {
  boardBets,
  COURTESY_ZONE,
  getBoardBet,
} from "../../shared/games/common/board/board-model.ts";
import * as texture from "../../src/games/common/board/board-texture.ts";
import * as selection from "../../src/games/splender-roulette/splender-chip-selection.ts";

const all = boardBets("jewelry");
const outside = all.filter(isOutsideBet);
const red = outside.find((bet) => bet.label === "RED") ?? outside[0]!;
const ids = (bets: readonly { id: string }[]) => bets.map(({ id }) => id).sort();
const own = (betId: string, asset: SplenderAsset) => ({ betId, asset });
const dimmed = (placed: ReturnType<typeof own>[], selected: SplenderAsset | null) =>
  ids(selection.dimmedOutsideBets(placed, selected));

test("何も置かず、万能宝石も選んでいなければ、外側のマスは暗くしない", () => {
  assert.deepEqual(dimmed([], null), []);
  assert.deepEqual(dimmed([], "coin"), []);
});

test("万能宝石を選ぶと、外側のマスがすべて暗くなる", () => {
  assert.deepEqual(dimmed([], "wild"), ids(outside));
});

test("万能宝石を置いた後は、選んでいなくても外側のマスがすべて暗い", () => {
  assert.deepEqual(dimmed([own("straight:5", "wild")], null), ids(outside));
});

test("コインは外側に1か所置いても、ほかの外側のマスが暗くならない", () => {
  assert.deepEqual(dimmed([own(red.id, "coin")], null), []);
});

test("宝石は外側に1か所置くと、ほかの外側のマスが暗くなり、置いたマスは暗くならない", () => {
  assert.deepEqual(
    dimmed([own(red.id, "ruby")], null),
    ids(outside.filter(({ id }) => id !== red.id)),
  );
});

test("画面で暗くする外側のマスは、サーバーが置けないと判定するマスと一致する", () => {
  const balance = { ...emptyBalance(10_000), ruby: 5, wild: 5 };
  const bet = (betId: string, asset: SplenderAsset): Bet => ({
    id: betId,
    owner: "red",
    betId,
    asset,
    amount: asset === "coin" ? 1000 : 1,
    ...(asset === "coin" ? { values: [1000 as const] } : {}),
  });
  for (const asset of ["coin", "ruby", "wild"] as const)
    for (const placed of [[], [bet("straight:5", asset)], [bet(red.id, asset)]]) {
      if (asset === "wild" && placed[0]?.betId === red.id) continue;
      const rejected = outside.filter(
        (target) => !canAddBet(placed, bet(target.id, asset), balance),
      );
      assert.deepEqual(dimmed(placed, asset), ids(rejected), `${asset} ${placed[0]?.betId}`);
    }
});

test("盤の暗転は、指定した外側のマスにもかかる", () => {
  const filled: number[][] = [];
  const context = {
    clearRect: () => {},
    save: () => {},
    restore: () => {},
    fillRect: (...rect: number[]) => filled.push(rect),
  };
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  const zone = getBoardBet(red.id, "jewelry")!.zone!;
  texture.drawBoardAvailability(canvas, [], "jewelry", [red]);
  assert.deepEqual(filled, [[zone.x, zone.y, zone.width, zone.height]]);
});

test("外側のマスをすべて暗くしても、置ける0/00のマスは暗くしない", () => {
  const cleared: number[][] = [];
  const context = {
    clearRect: (...rect: number[]) => cleared.push(rect),
    save: () => {},
    restore: () => {},
    fillRect: () => {},
  };
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  const { x, y, width, height } = COURTESY_ZONE;
  texture.drawBoardAvailability(canvas, [], "jewelry", outside);
  assert.deepEqual(cleared.at(-1), [x, y, width, height]);
});
