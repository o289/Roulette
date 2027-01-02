// @vitest-environment jsdom
// ROULETTE の待機画面が、フロアのルール設定(floor.settings)を読むことを確かめる(#246)。
import assert from "node:assert/strict";
import { screen, within } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import {
  DEFAULT_GAME_SETTINGS,
  selectGameMode,
  type GameSettings,
} from "../../shared/games/roulette/settings.ts";
import {
  button,
  click,
  inGame,
  noButton,
  openTable,
  roomState,
  useRouletteScreenTest,
} from "./helpers/roulette-screen.tsx";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useRouletteScreenTest();

/** 試合の設定は既定のまま、フロアの設定だけを変えた待機画面。 */
const waiting = (settings: GameSettings, role = "host") =>
  openTable(
    roomState({
      role,
      room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
      floor: { ...inGame, settings },
    }),
  );

test("フロアの設定が練習なら、待機画面に「NPCを追加」がない", async () => {
  await waiting(selectGameMode(undefined, PRACTICE));
  assert.ok(button("ゲーム開始"));
  assert.ok(noButton("NPCを追加"));
});

test("フロアの設定がBLUFFで2人なら、3人以上が必要と出て、開始を押せない", async () => {
  await waiting(selectGameMode(undefined, BLUFF));
  assert.ok(screen.getByText("ゲーム開始には3人以上が必要です"));
  assert.equal(button("ゲーム開始").disabled, true);
});

for (const [name, role, open] of [
  ["ホスト", "host", "ゲームルール設定"],
  ["ゲスト", "participant", "ゲームルール確認"],
] as const)
  test(`${name}の設定画面には、フロアの設定の値が出る`, async () => {
    const simple = selectGameMode(undefined, SIMPLE);
    const settings = { ...simple, values: { ...simple.values, betDurationSeconds: 15 } };
    await waiting(settings as GameSettings, role);
    await click(open);
    const dialog = within(screen.getByRole("dialog"));
    assert.ok(dialog.getByRole("heading", { name: SIMPLE.name }));
    const duration = dialog.getByRole("group", { name: SIMPLE.presets.betDurationSeconds.label });
    assert.match(duration.querySelector("output")!.textContent!, /^15/);
  });
