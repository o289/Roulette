import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { prodRoom } from "./helpers/prod-room.ts";

const HOUR = 60 * 60 * 1000;

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

async function createdRoom() {
  const room = await prodRoom({ name: "ABC123" });
  await room.create("host-token");
  return room;
}

async function pass(room: Awaited<ReturnType<typeof createdRoom>>, ms: number) {
  vi.setSystemTime(Date.now() + ms);
  await room.wake();
}

test("作ったまま誰も入らない部屋は、24時間で消える", async () => {
  const room = await createdRoom();
  await pass(room, 24 * HOUR - 1);
  assert.ok(room.saved());
  await pass(room, 1);
  assert.equal(room.saved(), undefined);
});

test("全員の接続が切れて24時間たつと、部屋と SPLENDER の対戦データが消える", async () => {
  const room = await createdRoom();
  const host = await room.connect("host-token");
  await pass(room, 30 * HOUR);
  host.close();
  await pass(room, 24 * HOUR);
  assert.equal(room.saved(), undefined);
  assert.deepEqual(room.splenderRequests, ["/reset"]);
  const late = await room.connect("host-token");
  assert.deepEqual(late.sent, [{ type: "error", code: "not_found" }]);
});

test("接続している人がいる部屋は、24時間たっても消えない", async () => {
  const room = await createdRoom();
  const host = await room.connect("host-token");
  const guest = await room.connect();
  host.close();
  for (let day = 0; day < 3; day += 1) await pass(room, 24 * HOUR);
  assert.ok(room.saved());
  guest.close();
});

test("24時間以内に入り直すと、そこから数え直す", async () => {
  const room = await createdRoom();
  await pass(room, 23 * HOUR);
  const host = await room.connect("host-token");
  host.close();
  await pass(room, 23 * HOUR);
  assert.ok(room.saved());
  await pass(room, HOUR);
  assert.equal(room.saved(), undefined);
});
