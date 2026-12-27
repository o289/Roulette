// @vitest-environment jsdom
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { SpectatorPanel } from "../../src/games/roulette/presentation/deathmatch/elimination.tsx";
import { createRoom } from "../../src/network/room-client.ts";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

test("部屋の作成が多すぎると断られた時は、時間をおくよう案内する", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 429 }));
  await assert.rejects(createRoom(), {
    message: "部屋の作成が続いています。1分ほど待ってから作り直してください。",
  });
  vi.unstubAllGlobals();
});

test("脱落した後の観戦パネルには、退出のボタンがない", () => {
  const player = { assets: 1000, stake: 0, totalBet: 0, confirmed: false, eliminated: false };
  const props = {
    match: { players: { red: player }, roundNumber: 2, minimumBet: 100, nextMinimumBet: 200 },
    onLeave: () => {},
  } as unknown as Parameters<typeof SpectatorPanel>[0];
  render(<SpectatorPanel {...props} />);
  assert.equal(screen.queryAllByRole("button").length, 0);
});
