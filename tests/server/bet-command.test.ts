import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { chipStake, toBetCommand } from "../../shared/games/common/bet-command.ts";
import type { ViewCommand as RoomCommand } from "./helpers/roulette-view.ts";
import type {
  SplenderCommand,
  SplenderGemAsset,
} from "../../shared/games/splender-roulette/splender-roulette.ts";

test("ROULETTE の通信の形(place + values)を、コインのBETの共通の命令に直す", () => {
  const command: RoomCommand = { type: "place", betId: "straight:17", values: [100, 10, 10] };
  assert.deepEqual(toBetCommand(command), {
    type: "place",
    betId: "straight:17",
    stake: { asset: "coin", values: [100, 10, 10] },
  });
  // 元の配列は共有しない(後から変えても、命令は変わらない)。
  const values = [10 as const];
  const converted = toBetCommand({ type: "place", betId: "straight:1", values });
  values.push(10);
  assert.deepEqual(converted && converted.type === "place" && converted.stake, chipStake([10]));
});

test("SPLENDER の通信の形(place + bet)を、コインと宝石の共通の命令に直す", () => {
  const coin: SplenderCommand = {
    type: "place",
    betId: "straight:1",
    bet: { asset: "coin", values: [1000] },
  };
  const gem: SplenderCommand = {
    type: "place",
    betId: "straight:1",
    bet: { asset: "ruby", count: 3 },
  };
  assert.deepEqual(toBetCommand<SplenderGemAsset>(coin), {
    type: "place",
    betId: "straight:1",
    stake: { asset: "coin", values: [1000] },
  });
  assert.deepEqual(toBetCommand<SplenderGemAsset>(gem), {
    type: "place",
    betId: "straight:1",
    stake: { asset: "ruby", count: 3 },
  });
});

test("取り消しと確定(confirmBet)は、どちらのゲームでも同じ名前で、BETでない命令は null", () => {
  assert.deepEqual(toBetCommand({ type: "undo" }), { type: "undo" });
  assert.deepEqual(toBetCommand({ type: "confirmBet" }), { type: "confirmBet" });
  for (const type of ["confirm", "start", "exchange", "action", "noble", "settings", "place"])
    assert.equal(toBetCommand({ type }), null);
});
