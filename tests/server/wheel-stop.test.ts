import assert from "node:assert/strict";
import { beforeAll, test } from "vite-plus/test";
import { runConsecutiveDiagnostics } from "../../shared/games/common/wheel/wheel-physics.ts";
import { wheelGeometryForVariant } from "../../shared/games/common/wheel/wheel-launch-pose.ts";
import { pocketOrder, type RouletteVariant } from "../../shared/games/common/roulette.ts";

// Issue #251 の完了条件。盤ごとに、同じホイールで続けて40回回す。
const VARIANTS: readonly RouletteVariant[] = ["european", "american", "jewelry"];
const SPINS = 40;

type Outcomes = Awaited<ReturnType<typeof runConsecutiveDiagnostics>>["outcomes"];
const results = new Map<RouletteVariant, Outcomes>();

// 40回×3種類の計算は重い(手元で約1分半)ので、1回だけ計算して全テストで使い、制限時間を延ばす。
beforeAll(async () => {
  for (const variant of VARIANTS)
    results.set(variant, (await runConsecutiveDiagnostics(SPINS, 60, variant)).outcomes);
}, 300_000);

/** 盤ごとの、条件に合わない回の一覧。全部の盤の結果をまとめて失敗に出す。 */
function failures(isBad: (outcome: Outcomes[number], variant: RouletteVariant) => boolean) {
  return VARIANTS.flatMap((variant) => {
    const outcomes = results.get(variant)!;
    assert.equal(outcomes.length, SPINS);
    return outcomes
      .filter((outcome) => isBad(outcome, variant))
      .map(
        ({ spin, elapsed, radius }) =>
          `${variant} ${spin}回目 ${elapsed.toFixed(1)}s 半径${radius.toFixed(4)}`,
      );
  });
}

test("新しい形で、3種類の盤が連続40回ともポケットで止まる", () => {
  assert.deepEqual(
    failures(({ result }, variant) => result === null || !pocketOrder(variant).includes(result)),
    [],
  );
});

test("新しい形で、回る時間の中央値が盤ごとに16〜20秒になる", () => {
  const medians = VARIANTS.map((variant) => {
    const times = results
      .get(variant)!
      .map(({ elapsed }) => elapsed)
      .sort((a, b) => a - b);
    assert.equal(times.length, SPINS);
    return { variant, median: (times[SPINS / 2 - 1]! + times[SPINS / 2]!) / 2 };
  });
  assert.deepEqual(
    medians
      .filter(({ median }) => median < 16 || median > 20)
      .map(({ variant, median }) => `${variant} ${median.toFixed(2)}s`),
    [],
  );
});

test("ボールが、ポケットの内側と外側の半径の間で止まる", () => {
  assert.deepEqual(
    failures(({ radius }, variant) => {
      const { innerRadius, outerRadius } = wheelGeometryForVariant(variant).pockets;
      return radius < innerRadius || radius > outerRadius;
    }),
    [],
  );
});
