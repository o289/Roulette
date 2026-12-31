import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { BOARD_BETS } from "../../shared/games/common/board/board-model.ts";
import type { PlacedBetChip } from "../../shared/games/common/state/board-bets.ts";
import type { ChipDenomination, ChipOwner } from "../../shared/games/common/state/chip-model.ts";

// 実装前でもテストを1件ずつ失敗させるため、対象はテストの中で読み込む。
const load = () => import("../../src/games/common/state/bet-outcome.ts");

let id = 0;
const chip = (
  betId: string,
  amount: ChipDenomination,
  owner: ChipOwner = "red",
): PlacedBetChip => ({
  id: `chip-${++id}`,
  batchId: "batch",
  owner,
  betId,
  amount,
});
const zone = (label: string) => {
  const bet = BOARD_BETS.find((value) => value.label === label);
  assert.ok(bet, label);
  return bet.id;
};
/** 100のチップを複数枚置く。 */
const hundreds = (betId: string, count: number, owner: ChipOwner = "red") =>
  Array.from({ length: count }, () => chip(betId, 100, owner));
/** 赤に500、2nd 12に200、17に100(合計800)。 */
const mixed = () => [
  ...hundreds(zone("RED"), 5),
  ...hundreds(zone("2nd 12"), 2),
  chip("straight:17", 100),
];

test("BETがなければ、当たり目は何も出さない", async () => {
  const { betOutcomes } = await load();
  assert.equal(betOutcomes([], "red", "european"), null);
});

test("1か所のBETでは、当たる番号だけがプラスで、他の番号は全部失う", async () => {
  const { betOutcomes } = await load();
  const view = betOutcomes([chip("straight:17", 100)], "red", "european");
  assert.ok(view);
  assert.equal(view.total, 100);
  assert.equal(view.outcomes.length, 37);
  for (const outcome of view.outcomes)
    assert.deepEqual(
      outcome,
      outcome.pocket === 17
        ? { pocket: 17, returned: 3600, net: 3500, result: "win" }
        : { pocket: outcome.pocket, returned: 0, net: -100, result: "lose" },
    );
});

test("複数のBETが重なる番号は、戻る額を合算する", async () => {
  const { betOutcomes } = await load();
  const view = betOutcomes(mixed(), "red", "european");
  assert.ok(view);
  const at = (pocket: number) => view.outcomes.find((outcome) => outcome.pocket === pocket);
  assert.equal(view.total, 800);
  assert.deepEqual(at(17), { pocket: 17, returned: 4200, net: 3400, result: "win" });
  assert.deepEqual(at(14), { pocket: 14, returned: 1600, net: 800, result: "win" });
  assert.deepEqual(at(1), { pocket: 1, returned: 1000, net: 200, result: "win" });
  assert.deepEqual(at(0), { pocket: 0, returned: 0, net: -800, result: "lose" });
});

test("当たっても合計で増えない番号は、一部戻るになる", async () => {
  const { betOutcomes } = await load();
  const view = betOutcomes(mixed(), "red", "european");
  assert.deepEqual(
    view?.outcomes.find((outcome) => outcome.pocket === 13),
    { pocket: 13, returned: 600, net: -200, result: "partial" },
  );
  const even = betOutcomes([chip(zone("RED"), 100), chip(zone("BLACK"), 100)], "red", "european");
  assert.deepEqual(
    even?.outcomes.find((outcome) => outcome.pocket === 1),
    { pocket: 1, returned: 200, net: 0, result: "partial" },
  );
});

test("他のプレイヤーのBETは、当たり目に含めない", async () => {
  const { betOutcomes } = await load();
  const others = [chip("straight:5", 100, "blue")];
  assert.equal(betOutcomes(others, "red", "european"), null);
  const view = betOutcomes([chip("straight:17", 100), ...others], "red", "european");
  assert.equal(view?.total, 100);
  assert.equal(view?.outcomes.find((outcome) => outcome.pocket === 5)?.returned, 0);
});

test("00や宝石の目があるルールでは、その番号の欄も出る", async () => {
  const { betOutcomes } = await load();
  const pockets = (variant: "american" | "jewelry") =>
    betOutcomes([chip("straight:17", 100)], "red", variant)?.outcomes.map(
      (outcome) => outcome.pocket,
    );
  const upTo = (last: number) => Array.from({ length: last + 1 }, (_, i) => i);
  assert.deepEqual(pockets("american"), upTo(37));
  assert.deepEqual(pockets("jewelry"), upTo(43));
});

test("プラスになる番号の数と、最大の収支を返す", async () => {
  const { betOutcomes } = await load();
  const view = betOutcomes(mixed(), "red", "european");
  assert.equal(view?.winCount, 19);
  assert.equal(view?.maxNet, 3400);
});
