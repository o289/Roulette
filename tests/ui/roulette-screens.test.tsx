// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { test } from "vite-plus/test";
import {
  MatchControlsLab,
  SpectatorLab,
  WaitingRoomLab,
} from "../../src/app/dev-lab/roulette-screens.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

test("「待機画面」でNPCを追加すると、参加者が増える", async () => {
  render(<WaitingRoomLab />);
  assert.ok(await screen.findByRole("heading", { name: "参加者 1 / 6" }));
  fireEvent.click(screen.getByRole("button", { name: "NPCを追加" }));
  assert.ok(await screen.findByRole("heading", { name: "参加者 2 / 6" }));
});

test("「観戦パネル」を選ぶと、生存者の表が表示される", async () => {
  render(<SpectatorLab />);
  const panel = await screen.findByLabelText("観戦パネル");
  assert.ok(within(panel).getByRole("table"));
});

test("「試合の操作」を選ぶと、試合の進行パネルが表示される", async () => {
  render(<MatchControlsLab />);
  assert.ok(await screen.findByLabelText("DEATH MATCHの進行"));
});
