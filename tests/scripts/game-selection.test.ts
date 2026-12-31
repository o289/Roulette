import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { selectGameId } from "../../src/game/select-game.ts";
import { GAME_MODES } from "../../shared/games/roulette/settings.ts";
import { settingsButtonLabel } from "../../src/games/roulette/settings-button.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";

const room = (phase: string, targetGameId: string | null) =>
  ({ floor: { phase, targetGameId } }) as unknown as RoomSnapshot;

test("カジノフロアにいる時は、ゲームの画面を出さない", () => {
  assert.equal(selectGameId(room("floor", null), true), undefined);
  assert.equal(selectGameId(room("floor", "roulette"), true), undefined);
});

test("読み込み中とゲーム中は、選んだゲームの画面を出す", () => {
  assert.equal(selectGameId(room("transitioning", "splender-roulette"), true), "splender-roulette");
  assert.equal(selectGameId(room("game", "splender-roulette"), true), "splender-roulette");
  assert.equal(selectGameId(room("game", "roulette"), true), "roulette");
});

test("フロアを使わない開発用の卓では、ROULETTEを出す", () => {
  assert.equal(selectGameId(room("floor", null), false), "roulette");
  assert.equal(selectGameId(undefined, false), "roulette");
});

test("モードのないゲームでは、共通の設定ボタンを出さない", () => {
  assert.equal(settingsButtonLabel([], true), null);
  assert.equal(settingsButtonLabel([], false), null);
});

test("モードがあるゲームでは、ホストにもゲストにも設定ボタンを出す", () => {
  assert.equal(settingsButtonLabel(GAME_MODES, true), "ゲームルール設定");
  assert.equal(settingsButtonLabel(GAME_MODES, false), "ゲームルール確認");
});
