import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  BOARD,
  BOARD_HIT_TOLERANCE,
  BOARD_HIT_TUNING,
  BOARD_BETS,
  COURTESY_ZONE,
  PAYOUT_MULTIPLIERS,
  boardBets,
  type RouletteBet,
  type BetKind,
  getBoardBet,
  hitTestBoard,
  resolveBoardBet,
} from "../shared/games/common/board/board-model.ts";
import {
  addBetBatch,
  addBetChip,
  undoBetChip,
  type PlacedBetChip,
} from "../shared/games/common/state/board-bets.ts";
import {
  isOutsideBet,
  layoutBetChips,
  stackRayDistance,
} from "../shared/games/common/board/board-chip-layout.ts";
import { BOARD_METERS, BOARD_TEXTURE_SIZE } from "../shared/games/common/board/board-model.ts";
import { boardAnchorToLocal } from "../shared/games/common/board/board-world.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  type ChipOwner,
  type ChipDenomination,
} from "../shared/games/common/state/chip-model.ts";
import { DOUBLE_ZERO, EUROPEAN_RED_NUMBERS } from "../shared/games/common/roulette.ts";
import {
  BET_GUIDE,
  betGuide,
  grossBetMultiplier,
} from "../src/games/common/presentation/bet-guide-data.ts";

const byId = new Map(BOARD_BETS.map((bet) => [bet.id, bet]));
const pointFor = (bet: RouletteBet) => bet.anchor;
const expectAt = (x: number, y: number, type: BetKind, nums: readonly number[]) => {
  const actual = hitTestBoard({ x, y });
  assert.equal(actual?.type, type, `${type} at ${x},${y}`);
  assert.deepEqual(actual?.numbers, nums);
};
assert.equal(BOARD_BETS.length, 157);
assert.equal(byId.size, BOARD_BETS.length);
assert.deepEqual(PAYOUT_MULTIPLIERS, {
  straight: 35,
  split: 17,
  street: 11,
  corner: 8,
  line: 5,
  dozen: 2,
  column: 2,
  outside: 1,
  zeroSplit: 17,
  zeroTrio: 11,
  zeroFour: 8,
  courtesy: 17,
  jewelPool: 20,
});
assert.equal(BET_GUIDE.length, 12);
assert.equal(BET_GUIDE.filter((entry) => entry.inside).length, 7);
const grossMultipliers = [36, 18, 12, 12, 9, 9, 6, 3, 3, 2, 2, 2];
BET_GUIDE.forEach((entry, index) => {
  assert.ok(entry.examples.length);
  for (const { bet } of entry.examples) {
    assert.equal(hitTestBoard(bet.anchor), bet);
    assert.equal(grossBetMultiplier(bet), grossMultipliers[index]);
    if (!entry.inside) assert.ok(!bet.numbers.includes(0));
  }
});
for (const bet of BOARD_BETS) {
  assert.ok(bet.id && bet.regions.length && Number.isFinite(bet.priority));
  assert.equal(bet.multiplier, PAYOUT_MULTIPLIERS[bet.type]);
  assert.equal(resolveBoardBet(pointFor(bet)).bet?.id, bet.id, `anchor ${bet.id}`);
  assert.equal(getBoardBet(bet.id), bet);
  assert.ok(
    bet.numbers.length && bet.numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 36),
  );
  const rowCol = (n: number) => [2 - ((n - 1) % 3), Math.floor((n - 1) / 3)];
  const sorted = (ns: readonly number[]) => [...ns].sort((a, b) => a - b);
  let expected;
  if (bet.type === "straight") expected = bet.label === "0" ? [0] : [Number(bet.label)];
  else if (bet.type === "zeroSplit")
    expected = [0, [3, 2, 1][Math.floor((bet.anchor.y - BOARD.zero.y) / BOARD.rowHeight)]];
  else if (bet.type === "zeroTrio") expected = bet.numbers.includes(3) ? [0, 2, 3] : [0, 1, 2];
  else if (bet.type === "zeroFour") expected = [0, 1, 2, 3];
  else if (bet.type === "split") {
    const colEdge = Math.round((bet.anchor.x - BOARD.numbers.x) / BOARD.cellWidth),
      rowEdge = Math.round((bet.anchor.y - BOARD.numbers.y) / BOARD.rowHeight);
    const xFraction = (bet.anchor.x - BOARD.numbers.x) / BOARD.cellWidth;
    if (Number.isInteger(xFraction) && colEdge > 0 && colEdge < 12) {
      const row = Math.max(
        0,
        Math.min(2, Math.floor((bet.anchor.y - BOARD.numbers.y) / BOARD.rowHeight)),
      );
      expected = [(colEdge - 1) * 3 + [3, 2, 1][row], colEdge * 3 + [3, 2, 1][row]];
    } else {
      const col = Math.max(
          0,
          Math.min(11, Math.floor((bet.anchor.x - BOARD.numbers.x) / BOARD.cellWidth)),
        ),
        r = rowEdge === 0 ? 0 : rowEdge - 1;
      expected = [col * 3 + [3, 2, 1][r], col * 3 + [3, 2, 1][r + 1]];
    }
  } else if (bet.type === "corner") {
    const c = Math.round((bet.anchor.x - BOARD.numbers.x) / BOARD.cellWidth),
      r = Math.round((bet.anchor.y - BOARD.numbers.y) / BOARD.rowHeight),
      nAt = (rr: number, cc: number) => cc * 3 + [3, 2, 1][rr];
    expected = sorted([nAt(r - 1, c - 1), nAt(r - 1, c), nAt(r, c - 1), nAt(r, c)]);
  } else if (bet.type === "street") {
    const c = Math.floor((bet.anchor.x - BOARD.numbers.x) / BOARD.cellWidth);
    expected = [c * 3 + 1, c * 3 + 2, c * 3 + 3];
  } else if (bet.type === "line") {
    const c = Math.round((bet.anchor.x - BOARD.numbers.x) / BOARD.cellWidth);
    expected = Array.from({ length: 6 }, (_, i) => 3 * c - 2 + i);
  } else if (bet.type === "dozen") {
    const d = Number.parseInt(bet.label, 10);
    expected = Array.from({ length: 12 }, (_, i) => (d - 1) * 12 + i + 1);
  } else if (bet.type === "column") {
    const row = bet.numbers.map(rowCol)[0][0];
    expected = Array.from({ length: 12 }, (_, c) => [3, 2, 1][row] + 3 * c);
  } else if (bet.type === "outside") {
    const all = Array.from({ length: 36 }, (_, i) => i + 1),
      label = bet.label;
    expected =
      label === "1 to 18"
        ? all.filter((n) => n <= 18)
        : label === "19 to 36"
          ? all.filter((n) => n >= 19)
          : label === "EVEN"
            ? all.filter((n) => n % 2 === 0)
            : label === "ODD"
              ? all.filter((n) => n % 2 === 1)
              : label === "RED"
                ? all.filter((n) => EUROPEAN_RED_NUMBERS.has(n))
                : all.filter((n) => !EUROPEAN_RED_NUMBERS.has(n));
    assert.ok(!bet.numbers.includes(0));
  }
  if (expected) assert.deepEqual(bet.numbers, sorted(expected), `numbers ${bet.id}`);
  for (const rect of bet.regions) {
    const mid = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    assert.ok(
      resolveBoardBet(mid).candidates.some((candidate) => candidate.id === bet.id),
      `region midpoint ${bet.id}`,
    );
    for (const edge of [
      { x: rect.x, y: mid.y },
      { x: rect.x + rect.width, y: mid.y },
      { x: mid.x, y: rect.y },
      { x: mid.x, y: rect.y + rect.height },
    ])
      assert.ok(
        resolveBoardBet(edge).candidates.some((candidate) => candidate.id === bet.id),
        `region edge ${bet.id}`,
      );
    for (const outside of [
      { x: rect.x - 1, y: mid.y },
      { x: rect.x + rect.width + 1, y: mid.y },
      { x: mid.x, y: rect.y - 1 },
      { x: mid.x, y: rect.y + rect.height + 1 },
    ]) {
      const shouldContain = bet.regions.some(
        (other) =>
          outside.x >= other.x &&
          outside.x <= other.x + other.width &&
          outside.y >= other.y &&
          outside.y <= other.y + other.height,
      );
      assert.equal(
        resolveBoardBet(outside).candidates.some((candidate) => candidate.id === bet.id),
        shouldContain,
        `region outside ${bet.id}`,
      );
    }
  }
}
// 通常マスの中心・境界の中点・プレイヤー近くで対応する基準点。
for (let n = 1; n <= 36; n++) {
  const c = Math.floor((n - 1) / 3),
    r = 2 - ((n - 1) % 3);
  expectAt(
    BOARD.numbers.x + (c + 0.5) * BOARD.cellWidth,
    BOARD.numbers.y + (r + 0.5) * BOARD.rowHeight,
    "straight",
    [n],
  );
}
expectAt(
  BOARD.zero.x + BOARD.zero.width / 2,
  BOARD.zero.y + BOARD.zero.height / 2,
  "straight",
  [0],
);
expectAt(BOARD.numbers.x + BOARD.cellWidth, BOARD.numbers.y + 105, "split", [3, 6]);
expectAt(BOARD.numbers.x + 100, BOARD.numbers.y + BOARD.rowHeight, "split", [2, 3]);
expectAt(
  BOARD.numbers.x + BOARD.cellWidth,
  BOARD.numbers.y + BOARD.rowHeight,
  "corner",
  [2, 3, 5, 6],
);
for (let c = 0; c < 12; c++)
  expectAt(
    BOARD.numbers.x + (c + 0.5) * BOARD.cellWidth,
    BOARD.numbers.y + BOARD.numbers.height,
    "street",
    [c * 3 + 1, c * 3 + 2, c * 3 + 3],
  );
for (let b = 1; b < 12; b++)
  expectAt(BOARD.numbers.x + b * BOARD.cellWidth, BOARD.numbers.y + BOARD.numbers.height, "line", [
    b * 3 - 2,
    b * 3 - 1,
    b * 3,
    b * 3 + 1,
    b * 3 + 2,
    b * 3 + 3,
  ]);
expectAt(
  BOARD.zero.x + BOARD.zero.width,
  BOARD.numbers.y + BOARD.numbers.height,
  "zeroFour",
  [0, 1, 2, 3],
);
for (const [r, nums] of [
  [0, [0, 3]],
  [1, [0, 2]],
  [2, [0, 1]],
] as const)
  expectAt(
    BOARD.zero.x + BOARD.zero.width,
    BOARD.zero.y + (r + 0.5) * BOARD.rowHeight,
    "zeroSplit",
    nums,
  );
expectAt(BOARD.zero.x + BOARD.zero.width, BOARD.zero.y + BOARD.rowHeight, "zeroTrio", [0, 2, 3]);
expectAt(
  BOARD.zero.x + BOARD.zero.width,
  BOARD.zero.y + 2 * BOARD.rowHeight,
  "zeroTrio",
  [0, 1, 2],
);
// 全長のスプリットとストリート領域。上側のマス境界は通常のストレート、外側の上端は無効。
expectAt(BOARD.numbers.x + BOARD.cellWidth, BOARD.numbers.y + 40, "split", [3, 6]);
expectAt(BOARD.numbers.x + 40, BOARD.numbers.y, "straight", [3]);
assert.equal(resolveBoardBet({ x: BOARD.numbers.x + 40, y: BOARD.numbers.y - 1 }).bet, null);
assert.equal(resolveBoardBet({ x: 100, y: BOARD.numbers.y + 100 }).bet, null);
assert.equal(resolveBoardBet({ x: 3201, y: 300 }).bet, null);
assert.equal(resolveBoardBet({ x: -1, y: 0 }).bet, null);
assert.equal(resolveBoardBet({ x: NaN, y: 0 }).bet, null);
// 交差点で必要となる局所的な優先順位。
const x = BOARD.numbers.x + BOARD.cellWidth,
  bottom = BOARD.numbers.y + BOARD.numbers.height;
assert.equal(
  resolveBoardBet({ x: BOARD.zero.x + BOARD.zero.width, y: bottom }).bet?.type,
  "zeroFour",
);
assert.equal(
  resolveBoardBet({ x: BOARD.numbers.x + BOARD.cellWidth, y: BOARD.numbers.y + BOARD.rowHeight })
    .bet?.type,
  "corner",
);
assert.equal(
  resolveBoardBet({ x: BOARD.numbers.x + BOARD.cellWidth, y: bottom - BOARD_HIT_TOLERANCE / 2 }).bet
    ?.type,
  "line",
);
assert.equal(
  resolveBoardBet({ x: BOARD.numbers.x + BOARD.cellWidth / 2, y: bottom }).bet?.type,
  "street",
);
// ヒステリシス幅を制限し、古いゼロ分割判定がトリオの接合点を覆わないようにする。
const trioJoint = { x: BOARD.zero.x + BOARD.zero.width, y: BOARD.zero.y + BOARD.rowHeight };
assert.equal(resolveBoardBet(trioJoint, "zeroSplit:0-3").bet?.type, "zeroTrio");
assert.equal(resolveBoardBet(trioJoint, "zeroSplit:0-3").retained, false);
const seamX = BOARD.numbers.x + BOARD.cellWidth,
  seamY = BOARD.numbers.y + 105;
assert.equal(
  resolveBoardBet({ x: seamX + BOARD_HIT_TOLERANCE + 3, y: seamY }, "split:3-6").bet?.id,
  "split:3-6",
);
assert.equal(
  resolveBoardBet({ x: seamX + BOARD_HIT_TOLERANCE + 7, y: seamY }, "split:3-6").bet?.type,
  "straight",
);
assert.equal(BOARD_HIT_TUNING.splitHalfWidth, BOARD_HIT_TOLERANCE);
assert.equal(BOARD_HIT_TUNING.cornerHalfWidth, BOARD_HIT_TOLERANCE);
assert.equal(hitTestBoard({ x: NaN, y: 0 }), null);
// 台帳の実操作を検証する。固定、不正入力、登録、別所有者、取り消し。
const empty: readonly PlacedBetChip[] = [];
assert.equal(
  addBetChip(empty, { playerId: "red", betId: "straight:1", chipId: "c1", amount: 1 }, false),
  empty,
);
assert.equal(
  addBetChip(empty, { playerId: "red", betId: "straight:1", chipId: "c1", amount: 1 }, undefined),
  empty,
);
assert.equal(
  addBetChip(empty, { playerId: "red", betId: "", chipId: "c1", amount: 1 }, true),
  empty,
);
assert.equal(
  addBetChip(empty, { playerId: "red", betId: "made-up", chipId: "c1", amount: 1 }, true),
  empty,
);
assert.equal(
  addBetChip(
    empty,
    { playerId: "toString" as ChipOwner, betId: "straight:1", chipId: "c1", amount: 1 },
    true,
  ),
  empty,
);
assert.equal(
  addBetChip(
    empty,
    { playerId: "red", betId: "straight:1", chipId: "c1", amount: 1 },
    null as unknown as undefined,
  ),
  empty,
);
let chips = addBetChip(
  empty,
  { playerId: "red", betId: "straight:1", chipId: "c1", amount: 2 },
  true,
);
chips = addBetChip(chips, { playerId: "blue", betId: "straight:1", chipId: "c2", amount: 2 }, true);
chips = addBetChip(
  chips,
  {
    playerId: "red",
    betId: "outside:1-2-3-4-5-6-7-8-9-10-11-12-13-14-15-16-17-18",
    chipId: "c3",
    amount: 5,
  },
  true,
);
assert.equal(chips.length, 3);
assert.notEqual(chips[0].owner, chips[1].owner);
assert.equal(
  addBetChip(chips, { playerId: "red", betId: "straight:1", chipId: "c2", amount: 1 }, true),
  chips,
);
const displayStacks = new Map<
  string,
  { id: string; owner: ChipOwner; anchor: RouletteBet["anchor"] }[]
>();
for (const chip of chips) {
  const bet = getBoardBet(chip.betId);
  assert.ok(bet);
  displayStacks.set(chip.betId, [
    ...(displayStacks.get(chip.betId) ?? []),
    { id: chip.id, owner: chip.owner, anchor: bet.anchor },
  ]);
}
assert.equal(displayStacks.get("straight:1")!.length, 2);
assert.equal(
  displayStacks.get("outside:1-2-3-4-5-6-7-8-9-10-11-12-13-14-15-16-17-18")![0].anchor.x,
  getBoardBet("outside:1-2-3-4-5-6-7-8-9-10-11-12-13-14-15-16-17-18")!.anchor.x,
);
assert.equal(undoBetChip(chips).length, 2);
assert.equal(undoBetChip(empty), empty);
const denominations = [1, 10, 100, 1000, 10] as const;
for (const bet of BOARD_BETS) {
  const request = {
    playerId: "red" as const,
    betId: bet.id,
    batchId: `batch-${bet.id}`,
    denominations,
  };
  const accepted = addBetBatch(chips, request, true);
  assert.equal(accepted.length, chips.length + denominations.length);
  const added = accepted.slice(chips.length);
  assert.deepEqual(
    added.map((chip) => chip.amount),
    denominations,
  );
  assert.ok(
    added.every(
      (chip) => chip.owner === "red" && chip.betId === bet.id && chip.batchId === request.batchId,
    ),
  );
  assert.deepEqual(undoBetChip(accepted), chips);
  assert.equal(addBetBatch(accepted, request, true), accepted);
  assert.equal(addBetBatch(chips, request, false), chips);
}
assert.equal(
  addBetBatch(
    chips,
    {
      playerId: "red",
      betId: "straight:1",
      batchId: "wrong",
      denominations: [10, 42 as ChipDenomination],
    },
    true,
  ),
  chips,
);
const players = ["red", "blue", "green", "black", "gold", "purple"] as const;
for (const bet of BOARD_BETS) {
  let mixed: readonly PlacedBetChip[] = [];
  for (const owner of [...players].reverse()) {
    mixed = addBetBatch(
      mixed,
      { playerId: owner, betId: bet.id, batchId: owner, denominations: [10, 100] },
      true,
    );
  }
  assert.deepEqual(
    undoBetChip(mixed, "green").map((chip) => chip.owner),
    mixed.filter((chip) => chip.owner !== "green").map((chip) => chip.owner),
  );
  const { mode, stacks } = layoutBetChips(bet, mixed);
  assert.deepEqual(
    stacks.flatMap(({ chips }) => chips.map(({ owner }) => owner)),
    players.flatMap((p) => [p, p]),
  );
  assert.deepEqual(
    stacks.flatMap(({ chips }) => chips.map(({ denomination }) => denomination)),
    players.flatMap(() => [10, 100]),
  );
  const center = boardAnchorToLocal(bet.anchor);
  if (isOutsideBet(bet)) {
    assert.equal(
      mode,
      bet.type === "column" ? "stack" : bet.type === "dozen" ? "row" : "grid",
      bet.id,
    );
    assert.ok(bet.zone);
    const width = (bet.zone.width * BOARD_METERS.width) / BOARD_TEXTURE_SIZE.width;
    const depth = (bet.zone.height * BOARD_METERS.height) / BOARD_TEXTURE_SIZE.height;
    for (const [i, stack] of stacks.entries()) {
      assert.ok(Math.abs(stack.x - center.x) + CHIP_DIAMETER_M / 2 < width / 2, bet.id);
      assert.ok(Math.abs(stack.z - center.z) + CHIP_DIAMETER_M / 2 < depth / 2, bet.id);
      for (const earlier of stacks.slice(0, i))
        assert.ok(Math.hypot(stack.x - earlier.x, stack.z - earlier.z) > CHIP_DIAMETER_M, bet.id);
    }
  } else {
    assert.equal(mode, "stack");
    assert.deepEqual([stacks[0].x, stacks[0].z], [center.x, center.z]);
  }
}
const column = BOARD_BETS.find((bet) => bet.type === "column");
assert.ok(column);
const modes = [];
let round: readonly PlacedBetChip[] = [];
for (const owner of players.slice(0, 5)) {
  round = addBetBatch(
    round,
    { playerId: owner, betId: column.id, batchId: `turn-${owner}`, denominations: [100] },
    true,
  );
  modes.push(layoutBetChips(column, round).mode);
}
for (const owner of ["gold", "black", "green"] as const) {
  round = undoBetChip(round, owner);
  modes.push(layoutBetChips(column, round).mode);
}
assert.deepEqual(modes, ["row", "row", "grid", "grid", "stack", "grid", "grid", "row"]);
const firstStack = layoutBetChips(column, round).stacks[0];
assert.ok(
  Math.abs(
    stackRayDistance(
      { x: firstStack.x, y: 1, z: firstStack.z },
      { x: 0, y: -1, z: 0 },
      firstStack,
      0,
    ) -
      (1 - CHIP_THICKNESS_M),
  ) < 1e-10,
);
assert.equal(
  stackRayDistance(
    { x: firstStack.x + CHIP_DIAMETER_M, y: 1, z: firstStack.z },
    { x: 0, y: -1, z: 0 },
    firstStack,
    0,
  ),
  Infinity,
);
assert.ok(
  Number.isFinite(
    stackRayDistance(
      { x: firstStack.x - 0.05, y: CHIP_THICKNESS_M / 2, z: firstStack.z },
      { x: 1, y: 0, z: 0 },
      firstStack,
      0,
    ),
  ),
);
// 複合ヒット判定の計測（点を1万個使い、呼び出しごとの平均値と95パーセンタイルを報告）。
const samples = [];
for (let i = 0; i < 10000; i++) {
  const p = { x: 350 + ((i * 7919) % 2900), y: 140 + ((i * 3571) % 1120) };
  const t = performance.now();
  resolveBoardBet(p, i % 2 ? null : "split:3-6");
  samples.push(performance.now() - t);
}
samples.sort((a, b) => a - b);
const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
console.log(
  `PASS 157 bets; shared boundaries, invalid regions, lock/registration/owner/undo and mixed-denomination batches. Mixed 10k resolves: avg ${(avg * 1000).toFixed(1)}µs, p95 ${(samples[Math.floor(samples.length * 0.95)] * 1000).toFixed(1)}µs`,
);

const american = boardBets("american");
for (const bet of american) {
  assert.equal(hitTestBoard(bet.anchor, "american"), bet, bet.id);
  if (isOutsideBet(bet))
    assert.ok(!bet.numbers.includes(0) && !bet.numbers.includes(DOUBLE_ZERO), bet.id);
}
for (const entry of betGuide("american")) {
  for (const { bet } of entry.examples) assert.equal(hitTestBoard(bet.anchor, "american"), bet);
}
const courtesy = american.find((bet) => bet.type === "courtesy");
assert.ok(courtesy);
assert.deepEqual(courtesy.numbers, [0, DOUBLE_ZERO]);
assert.equal(grossBetMultiplier(courtesy), 18);
assert.equal(getBoardBet(courtesy.id), null);
const { x: left, width, y: top, height } = COURTESY_ZONE;
for (const y of [top, top + height / 2, top + height]) {
  assert.equal(hitTestBoard({ x: left, y }, "american"), courtesy);
  assert.equal(hitTestBoard({ x: left + width, y }, "american"), courtesy);
  assert.equal(resolveBoardBet({ x: left - 1, y }, courtesy.id, "american").bet?.label, "2nd 12");
  assert.equal(
    resolveBoardBet({ x: left + width + 1, y }, courtesy.id, "american").bet?.label,
    "3rd 12",
  );
}
assert.equal(getBoardBet(`straight:${DOUBLE_ZERO}`), null);
console.log(
  `PASS ${american.length} American BET anchors and guide examples, including both Courtesy edges`,
);
