// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, test, vi } from "vite-plus/test";
import { EntryView } from "../../src/features/lobby/entry-view.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();
afterEach(() => void vi.useRealTimers());

const open = () => render(<EntryView onEnter={() => {}} invitedRoomId={null} />);
const DOOR = "VIP専用扉を開く";
const door = () => screen.getByRole("button", { name: DOOR });
const placard = (name: string) => screen.queryByRole("button", { name });

test("画面を開くと、読み込みを待たずに「VIP専用扉を開く」が出て、部屋の札はない", () => {
  open();
  assert.ok(door());
  assert.equal(placard("部屋を作成"), null);
  assert.equal(placard("部屋に参加"), null);
});

test("扉を開けると、短い動きのあとに「部屋を作成」と「部屋に参加」が出る", async () => {
  open();
  fireEvent.click(door());
  assert.equal(placard("部屋を作成"), null);
  assert.ok(await screen.findByRole("button", { name: "部屋を作成" }, { timeout: 3_000 }));
  assert.ok(placard("部屋に参加"));
});

test("動きを減らす設定では、すぐに受付が出る", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  open();
  fireEvent.click(door());
  assert.ok(placard("部屋を作成"));
  assert.ok(placard("部屋に参加"));
});

test("扉を続けて押しても、受付は1回だけ出る", () => {
  vi.useFakeTimers();
  open();
  fireEvent.click(door());
  act(() => void vi.advanceTimersByTime(600));
  fireEvent.click(door());
  act(() => void vi.advanceTimersByTime(400));
  // 2回目の押下で動きがやり直されず、最初の押下から約1秒で受付が1回だけ出る。
  assert.equal(screen.getAllByRole("button", { name: "部屋を作成" }).length, 1);
});
