// @vitest-environment jsdom
// ROULETTE の待機画面の台が、ルール設定の盤の区分に合うことを確かめる(#246)。
import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import { inGame, openTable, roomState, useRouletteScreenTest } from "./helpers/roulette-screen.tsx";

/** 3Dの卓を作った時の盤の区分。 */
const made = vi.hoisted(() => ({ variants: [] as unknown[] }));

vi.mock("../../src/games/roulette/scene/integrated-scene.ts", async () => {
  const fake = await import("./helpers/fake-integrated-scene.ts");
  return {
    IntegratedTableScene: class extends fake.IntegratedTableScene {
      constructor(...args: unknown[]) {
        super();
        // 5番目の引数が、盤の区分。
        made.variants.push(args[4]);
      }
    },
  };
});

useRouletteScreenTest();

beforeEach(() => {
  made.variants.length = 0;
});

test("ROULETTEの待機画面は、ホストが選んだ盤の区分の台を描く", async () => {
  const waiting = (variant: string) =>
    roomState({
      role: "participant",
      room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
      floor: { ...inGame, settings: { ...DEFAULT_GAME_SETTINGS, variant } },
    });
  const table = await openTable(waiting("american"));
  assert.equal(made.variants.at(-1), "american");
  await table.update(waiting("jewelry"));
  assert.equal(made.variants.at(-1), "jewelry");
});
