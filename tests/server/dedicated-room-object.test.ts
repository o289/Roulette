import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { prodSplenderRoom } from "./helpers/prod-room.ts";

beforeEach(() => {
  vi.useFakeTimers();
  // Workers の performance.now は Date.now と同じ起点なので、テストでもそろえる。
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const seed = () => ({
  host: "red",
  members: [
    { id: "red", token: "red-token", name: "ホスト" },
    { id: "blue", token: "blue-token", name: "参加者" },
  ],
  settings: defaultSplenderSettings(),
});

test("専用の部屋は、形の違う開始の内容を400で断り、何も保存しない", async () => {
  const table = await prodSplenderRoom();
  for (const body of [null, { ...seed(), host: "green" }, { ...seed(), members: [] }])
    assert.equal((await table.start(body)).status, 400);
  assert.equal(table.saved(), undefined);
  assert.equal(table.alarmAt(), null);
});

test("専用の部屋は、開始すると保存と予約をし、取りやめると両方を消す", async () => {
  const table = await prodSplenderRoom();
  assert.deepEqual(await table.status(), { phase: null });
  assert.equal((await table.start(seed())).status, 204);
  assert.deepEqual(await table.status(), { phase: "betting" });
  assert.ok(table.saved());
  const deadline = table.alarmAt();
  assert.ok(deadline);
  assert.equal((await table.reset()).status, 204);
  assert.deepEqual(await table.status(), { phase: null });
  assert.equal(table.saved(), undefined);
  assert.equal(table.alarmAt(), null);
  // 取りやめた卓の締切は、もう動かない。
  await vi.advanceTimersByTimeAsync(deadline - Date.now() + 1_000);
  assert.equal(table.saved(), undefined);
  assert.equal(table.alarmAt(), null);
});

test("専用の部屋を開始し直すと、前の部屋につないでいた人へは何も届かない", async () => {
  const table = await prodSplenderRoom();
  await table.start(seed());
  const before = await table.connect("red-token");
  const received = before.sent.length;
  await vi.advanceTimersByTimeAsync(1_000);
  await table.start(seed());
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  assert.equal(before.sent.length, received);
});

test("専用の部屋は、締切がなくなると予約を消し、退出した人へは届けない", async () => {
  const table = await prodSplenderRoom();
  await table.start(seed());
  const red = await table.connect("red-token");
  const blue = await table.connect("blue-token");
  assert.ok(table.alarmAt());
  blue.command({ type: "leave" });
  const received = blue.sent.length;
  assert.deepEqual(blue.sent.at(-1), { type: "left" });
  red.command({ type: "leave" });
  assert.equal(table.alarmAt(), null);
  assert.equal(blue.sent.length, received);
});

test("開始していない専用の部屋への接続には、not_found を返す", async () => {
  const table = await prodSplenderRoom();
  const player = await table.connect("red-token");
  assert.deepEqual(player.sent, [{ type: "error", code: "not_found" }]);
});
