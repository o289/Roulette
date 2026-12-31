import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { ROOM_ID } from "../../shared/protocol.ts";
import { prodRoom } from "./helpers/prod-room.ts";

async function join(saved?: unknown) {
  const room = await prodRoom({ name: ROOM_ID, saved });
  const player = await room.connect();
  player.close();
  return player.sent;
}

test("本番では、固定の共有卓 roulette に接続すると not_found になる", async () => {
  assert.deepEqual(await join(), [{ type: "error", code: "not_found" }]);
});

test("本番では、以前に保存された共有卓があっても not_found になる", async () => {
  const saved = { state: createWaitingRoomState("old-token"), alarmAt: null };
  assert.deepEqual(await join(saved), [{ type: "error", code: "not_found" }]);
});
