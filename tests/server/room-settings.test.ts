import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  DEFAULT_GAME_SETTINGS,
  cyclePreset,
  readGameSettings,
  selectGameMode,
} from "../../shared/games/roulette/settings.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { rouletteRoom, waitingRouletteState } from "./helpers/roulette-room.ts";
import type { RoomCommand, RoomSnapshot } from "../../shared/protocol.ts";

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

test("ROULETTEのルール設定は、ホストだけが開始の前にだけ変えられ、全員に届く", () => {
  const token = crypto.randomUUID();
  const state = waitingRouletteState(token);
  const game = rouletteRoom({ state, driver: { after: () => () => {}, playRound() {} } });
  function connect(joinToken?: string) {
    const { messages, send } = game.connect(joinToken);
    const settings = () => {
      const delivered = [...messages]
        .reverse()
        .find((message) => message.type === "state" || message.type === "joined");
      assert.ok(delivered);
      return (delivered.state as RoomSnapshot).floor?.settings;
    };
    return { send, settings, last: () => messages.at(-1) };
  }
  const host = connect(token);
  const guest = connect();
  host.send({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  host.send({ type: "gameReady", transitionId: 1 });
  guest.send({ type: "gameReady", transitionId: 1 });
  assert.equal(state.floor.phase, "game");

  const draft = cyclePreset(
    cyclePreset(DEFAULT_GAME_SETTINGS, "initialFunds", 1),
    "increaseInterval",
    1,
  );
  const update = (settings: unknown): RoomCommand => ({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings,
  });
  guest.send(update(draft));
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  host.send(update({ mode: draft.mode, values: {} }));
  assert.deepEqual(host.last(), { type: "error", code: "invalid" });
  assert.deepEqual(state.floor.settings, DEFAULT_GAME_SETTINGS);

  host.send(update(draft));
  assert.deepEqual(host.settings(), draft);
  assert.deepEqual(guest.settings(), draft);
  assert.deepEqual(connect().settings(), draft);

  host.send({ type: "startSelectedGame", gameId: "roulette" });
  assert.equal(state.room?.phase, "playing");
  host.send(update(DEFAULT_GAME_SETTINGS));
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.deepEqual(guest.settings(), draft);
});
