import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { JEWEL_RACE } from "../../shared/games/roulette/modes/jewel-race.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { TARGET_RACE } from "../../shared/games/roulette/modes/target-race.ts";
import {
  defaultSplenderSettings,
  SPLENDER_PRESETS,
} from "../../shared/games/splender-roulette/splender-roulette.ts";

test("設定の選択肢と初期値は、決まった内容になる", () => {
  assert.deepEqual(SPLENDER_PRESETS, {
    initialCoins: [5000, 10000, 20000, 50000, 100000],
    target: [10, 15, 20, 25, 30],
    actions: [30, 60, 90, 120],
    bets: [15, 30, 60, 90, 120],
  });
  assert.deepEqual(defaultSplenderSettings(), {
    initialCoins: 10000,
    target: 15,
    actionSeconds: 90,
    betSeconds: 60,
    npcPreferences: [],
  });
  // BET受付時間は、ROULETTE の各モードと SPLENDER で同じ。
  for (const mode of [DEATHMATCH, SIMPLE, JEWEL_RACE, TARGET_RACE, BLUFF]) {
    const { options, defaultValue, unit, label } = mode.presets.betDurationSeconds;
    assert.deepEqual(
      { options, defaultValue, unit, label },
      { options: [15, 30, 60, 90, 120], defaultValue: 60, unit: "秒", label: "BET受付時間" },
    );
  }
  // SIMPLE と DEATHMATCH は、初期資産、最低BET額、使える盤が同じ。
  const funds = {
    label: "初期資産",
    options: [2_500, 5_000, 10_000, 20_000],
    defaultValue: 5_000,
  };
  const minimumBet = {
    label: "初期最低BET額",
    options: [100, 250, 500, 1_000],
    defaultValue: 250,
  };
  assert.deepEqual(DEATHMATCH.presets.initialFunds, funds);
  assert.deepEqual(SIMPLE.presets.initialFunds, funds);
  assert.deepEqual(DEATHMATCH.presets.initialMinimumBet, minimumBet);
  assert.deepEqual(SIMPLE.presets.minimumBet, minimumBet);
  assert.deepEqual(DEATHMATCH.rouletteVariants, ["european", "american", "jewelry"]);
  assert.deepEqual(SIMPLE.rouletteVariants, ["european", "american", "jewelry"]);
});
