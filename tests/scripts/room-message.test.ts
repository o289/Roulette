import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  interpretRoomMessage,
  nextRoomState,
  roomAfterDisconnect,
} from "../../src/game/room-message.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";

function snapshot(patch: Record<string, unknown> = {}) {
  return {
    owner: "red",
    round: { id: 3, phase: "open" },
    wheel: null,
    room: { phase: "playing" },
    ...patch,
  } as unknown as RoomSnapshot;
}

test("今より古いラウンドの状態は反映しない", () => {
  const current = snapshot();
  const older = snapshot({ round: { id: 2, phase: "open" } });
  const newer = snapshot({ round: { id: 4, phase: "open" } });
  assert.equal(nextRoomState(current, older), current);
  assert.equal(nextRoomState(current, newer), newer);
  assert.equal(nextRoomState(undefined, older), older);
});

test("接続の引き継ぎは、通常のエラー文と分けて扱う", () => {
  const error = (code: string) =>
    interpretRoomMessage({ type: "error", code } as RoomMessage, true);
  assert.deepEqual(error("replaced"), { kind: "replaced" });
  assert.deepEqual(error("full"), { kind: "error", status: "満席です" });
  assert.deepEqual(error("rejected"), { kind: "error", status: "操作を反映できませんでした" });
});

test("部屋が閉じた・退出した・部屋がない時は、入口へ戻る", () => {
  const read = (message: unknown, entered: boolean) =>
    interpretRoomMessage(message as RoomMessage, entered).kind;
  assert.equal(read({ type: "roomClosed" }, false), "leave");
  assert.equal(read({ type: "left" }, false), "leave");
  assert.equal(read({ type: "error", code: "not_found" }, true), "leave");
  assert.equal(read({ type: "error", code: "not_found" }, false), "error");
});

test("切断した時、終了した試合の状態は残し、それ以外は消す", () => {
  const finished = snapshot({ round: { id: 3, phase: "finished" } });
  assert.equal(roomAfterDisconnect(finished), finished);
  assert.equal(roomAfterDisconnect(snapshot()), undefined);
  assert.equal(roomAfterDisconnect(undefined), undefined);
});
