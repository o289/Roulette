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

function state(patch: Record<string, unknown> = {}, accepted?: string) {
  const message = { type: "state", state: snapshot(patch), accepted } as RoomMessage;
  const update = interpretRoomMessage(message, false);
  assert.equal(update.kind, "state");
  return update as Extract<typeof update, { kind: "state" }>;
}

const player = (patch: Record<string, unknown>) => ({
  deathmatch: { players: { red: { confirmed: false, eliminated: false, ...patch } } },
});

test("今より古いラウンドの状態は反映しない", () => {
  const current = snapshot();
  const older = snapshot({ round: { id: 2, phase: "open" } });
  const newer = snapshot({ round: { id: 4, phase: "open" } });
  assert.equal(nextRoomState(current, older), current);
  assert.equal(nextRoomState(current, newer), newer);
  assert.equal(nextRoomState(undefined, older), older);
});

test("BETを置けた・確定した・脱落した時は、選択中のチップを消す", () => {
  assert.equal(state().clearSelection, false);
  assert.equal(state({}, "place").clearSelection, true);
  assert.equal(state(player({ confirmed: true })).clearSelection, true);
  assert.equal(state(player({ eliminated: true })).clearSelection, true);
  assert.equal(state({ practice: { confirmed: ["red"] } }).clearSelection, true);
  assert.equal(state({ round: { id: 3, phase: "spinning" } }).clearSelection, true);
});

test("BET受付中で未確定の時は、前の精算の記録を消す", () => {
  assert.equal(state().betting, true);
  assert.equal(state(player({})).betting, true);
});

test("BET受付中で未確定でない時は、BET盤のドラッグと早見表を閉じる", () => {
  assert.equal(state({ round: { id: 3, phase: "closed" } }).betting, false);
  assert.equal(state({ room: { phase: "waiting" } }).betting, false);
  assert.equal(state(player({ confirmed: true })).betting, false);
  assert.equal(state({ practice: { confirmed: ["red"] } }).betting, false);
});

test("接続の引き継ぎと枚数の上限は、通常のエラー文と分けて扱う", () => {
  const error = (code: string) =>
    interpretRoomMessage({ type: "error", code } as RoomMessage, true);
  assert.deepEqual(error("replaced"), { kind: "replaced" });
  assert.deepEqual(error("chip_limit"), { kind: "chipLimit" });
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

test("入室した・試合を始めた・再戦した・待機中の時は、選択中のチップを消す", () => {
  const joined = interpretRoomMessage({ type: "joined", state: snapshot() } as RoomMessage, false);
  assert.equal(joined.kind === "state" && joined.clearSelection, true);
  assert.equal(state({}, "startGame").clearSelection, true);
  assert.equal(state({}, "rematch").clearSelection, true);
  assert.equal(state({ room: { phase: "waiting" } }).clearSelection, true);
});
