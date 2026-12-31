import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  DEFAULT_GAME_SETTINGS,
  cyclePreset,
  readGameSettings,
  selectGameMode,
} from "../../shared/games/roulette/settings.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { confirmRoomSettings } from "../../server/core/games/roulette/room-settings.ts";

test("DEATH MATCHは指定された5つの初期値で始まる", () => {
  assert.deepEqual(DEFAULT_GAME_SETTINGS, {
    mode: "deathmatch",
    values: {
      initialFunds: 5_000,
      initialMinimumBet: 250,
      minimumBetIncrease: 250,
      increaseInterval: 1,
      betDurationSeconds: 60,
    },
  });
  assert.deepEqual(readGameSettings(DEFAULT_GAME_SETTINGS), DEFAULT_GAME_SETTINGS);
});

test("各プリセットは確定値を変えずに両方向へ巡回する", () => {
  for (const [key, preset] of Object.entries(DEATHMATCH.presets)) {
    const initial = {
      ...DEFAULT_GAME_SETTINGS,
      values: { ...DEFAULT_GAME_SETTINGS.values, [key]: preset.options[0] },
    };
    const last = cyclePreset(initial, key, -1);
    const readout: Readonly<Record<string, number>> = last.values;
    assert.equal(readout[key], preset.options.at(-1));
    assert.deepEqual(cyclePreset(last, key, 1), initial);
  }
  assert.equal(DEFAULT_GAME_SETTINGS.values.initialFunds, 5_000);
});

test("モード切替時は初期値を使い、再選択時は編集内容を保つ", () => {
  const secondary = { ...DEATHMATCH, id: "alternate" } as const;
  const edited = cyclePreset(DEFAULT_GAME_SETTINGS, "initialFunds", 1);
  assert.equal(selectGameMode(edited, DEATHMATCH), edited);
  const switched = selectGameMode(edited, secondary);
  assert.equal(switched.mode, "alternate");
  assert.equal(switched.values.initialFunds, 5_000);
  assert.deepEqual(selectGameMode(switched, DEATHMATCH), DEFAULT_GAME_SETTINGS);
});

test("不明なモードや不足・余分・非対応のプリセット値を拒否する", () => {
  const { mode, values } = DEFAULT_GAME_SETTINGS;
  const { initialFunds, ...missing } = values;
  assert.equal(readGameSettings({ mode: "alternate", values }), null);
  assert.equal(readGameSettings({ mode, values: missing }), null);
  assert.equal(readGameSettings({ mode, values: { ...values, extra: 1 } }), null);
  assert.equal(
    readGameSettings({ mode, values: { ...values, initialFunds: initialFunds + 1 } }),
    null,
  );
  assert.equal(readGameSettings({ mode, values: { ...values, betDurationSeconds: "60" } }), null);
  assert.equal(readGameSettings({ mode, values: Object.create(values) }), null);
});

test("待機室のホストだけが確定済み設定全体を置き換えられる", () => {
  const waiting = { phase: "waiting", settings: DEFAULT_GAME_SETTINGS } as const;
  const playing = { ...waiting, phase: "playing" } as const;
  const draft = cyclePreset(
    cyclePreset(waiting.settings, "initialFunds", 1),
    "increaseInterval",
    1,
  );

  assert.equal(confirmRoomSettings(waiting, "participant", draft), null);
  assert.equal(confirmRoomSettings(playing, "host", draft), null);
  assert.equal(confirmRoomSettings(waiting, "host", { mode: draft.mode, values: {} }), null);
  assert.equal(waiting.settings, DEFAULT_GAME_SETTINGS);
  assert.deepEqual(confirmRoomSettings(waiting, "host", draft), {
    phase: "waiting",
    settings: draft,
  });
});
