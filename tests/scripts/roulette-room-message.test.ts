import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  rouletteMessageUpdate,
  rouletteStateAfterDisconnect,
  rouletteStateChanges,
} from "../../src/games/roulette/roulette-room-message.ts";
import type { ViewMessage as RoomMessage } from "../server/helpers/roulette-view.ts";
import type { ViewState as RoomSnapshot } from "../server/helpers/roulette-view.ts";

type StateMessage = Extract<RoomMessage, { type: "joined" } | { type: "state" }>;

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
  const message = { type: "state", state: snapshot(patch), accepted } as StateMessage;
  return rouletteStateChanges(
    message,
    message.state,
    message.type === "state" ? message.accepted : undefined,
  );
}

const player = (patch: Record<string, unknown>) => ({
  deathmatch: { players: { red: { confirmed: false, eliminated: false, ...patch } } },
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

test("枚数の上限は、通常のエラー文と分けて扱う", () => {
  assert.deepEqual(rouletteMessageUpdate({ type: "error", code: "chip_limit" } as RoomMessage), {
    kind: "chipLimit",
  });
});

test("入室した・試合を始めた・再戦した・待機中の時は、選択中のチップを消す", () => {
  const first = snapshot();
  const joined = { type: "joined", state: first } as unknown as StateMessage;
  assert.equal(rouletteStateChanges(joined, first, undefined).clearSelection, true);
  assert.equal(state({}, "startGame").clearSelection, true);
  assert.equal(state({}, "rematch").clearSelection, true);
  assert.equal(state({ room: { phase: "waiting" } }).clearSelection, true);
});

test("切断した時、終了した試合の状態は残し、それ以外は消す", () => {
  const finished = snapshot({ round: { id: 3, phase: "finished" } });
  assert.equal(rouletteStateAfterDisconnect(finished), finished);
  assert.equal(rouletteStateAfterDisconnect(snapshot()), undefined);
  assert.equal(rouletteStateAfterDisconnect(undefined), undefined);
});
