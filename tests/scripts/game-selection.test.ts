import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { selectGameId } from "../../src/game/select-game.ts";
import { casinoFloorGame, type CasinoFloorGameDefinition } from "../../shared/casino-games.ts";
import { settingsButtonLabel } from "../../src/game/settings-button.ts";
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

test("modes が空のゲームでは、共通の設定ボタンを出さない", () => {
  assert.equal(settingsButtonLabel(casinoFloorGame("splender-roulette").modes, true), null);
  assert.equal(settingsButtonLabel(casinoFloorGame("craps").modes, false), null);
});

test("modes があるゲームでは、ホストにもゲストにも設定ボタンを出す", () => {
  const { modes } = casinoFloorGame("roulette");
  assert.equal(settingsButtonLabel(modes, true), "ゲームルール設定");
  assert.equal(settingsButtonLabel(modes, false), "ゲームルール確認");
});

// 型の確認: modes は省略も null も undefined も書けない(型チェックで確かめる)。
const base = {
  id: "example",
  name: "EXAMPLE",
  enterable: false,
  summary: "",
  playerCount: "",
  basicRules: "",
  placement: casinoFloorGame("roulette").placement,
} as const;
// @ts-expect-error modes は省略できない
export const omitted: CasinoFloorGameDefinition = base;
// @ts-expect-error modes に null は書けない
export const withNull: CasinoFloorGameDefinition = { ...base, modes: null };
// @ts-expect-error modes に undefined は書けない
export const withUndefined: CasinoFloorGameDefinition = { ...base, modes: undefined };
