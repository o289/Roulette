// ROULETTE の開始の印(floor.started)と、フロアのルール設定(floor.settings)を守るテスト(#246)。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { rouletteRoom, waitingRouletteState } from "./helpers/roulette-room.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import {
  DEFAULT_GAME_SETTINGS,
  readGameSettings,
  selectGameMode,
  type GameSettings,
} from "../../shared/games/roulette/settings.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import type { CasinoGameId } from "../../shared/casino-games.ts";
import type { RoomCommand } from "../../shared/protocol.ts";

const rejected = { type: "error", code: "rejected" };

/** ホストとゲストの部屋。SPLENDER の専用の部屋は、代わりの物にする。 */
function setup() {
  const token = crypto.randomUUID();
  const state = waitingRouletteState(token);
  const game = rouletteRoom({
    state,
    driver: { after: () => () => {}, playRound() {}, cancelRound() {} },
    casinoGames: { "splender-roulette": { start() {}, canReturn: () => true, reset() {} } },
  });
  const host = game.connect(token);
  const guest = game.connect();
  const enter = (gameId: CasinoGameId) => {
    const transitionId = state.floor.transitionId + 1;
    host.send({ type: "enterGame", gameId, transitionId });
    host.send({ type: "gameReady", transitionId });
    guest.send({ type: "gameReady", transitionId });
    assert.equal(state.floor.phase, "game");
    assert.equal(state.floor.targetGameId, gameId);
  };
  const update = (gameId: CasinoGameId, settings: unknown) =>
    host.send({ type: "updateSelectedGameSettings", gameId, settings });
  const returnToFloor = () => {
    host.send({ type: "returnToFloor", transitionId: state.floor.transitionId });
    assert.equal(state.floor.phase, "floor");
  };
  /** 試合の結果の画面にする。 */
  const finish = () => {
    state.room = { ...state.room!, phase: "finished" };
    state.round = { id: state.round.id, phase: "finished" };
  };
  /** ROULETTE の待機画面で設定を選び、開始する。 */
  const start = (settings: GameSettings) => {
    enter("roulette");
    update("roulette", settings);
    host.send({ type: "startSelectedGame", gameId: "roulette" });
    assert.equal(state.room?.phase, "playing");
  };
  return { state, host, enter, update, returnToFloor, finish, start };
}

const simple = selectGameMode(undefined, SIMPLE);

test("ROULETTEは、開始した後と再戦した後に、開始の印が立つ", () => {
  const { state, host, finish, start } = setup();
  assert.ok(!state.floor.started);
  start(simple);
  assert.equal(state.floor.started, true);
  finish();
  host.send({ type: "rematch" });
  assert.equal(state.room?.phase, "playing");
  assert.equal(state.floor.started, true);
});

for (const [name, settings, back] of [
  ["待機に戻った", simple, { type: "returnToWaiting" }],
  ["設定に戻った", simple, { type: "returnToSettings" }],
  ["フロアに戻った", simple, { type: "returnToFloor" }],
  ["練習を終了した", selectGameMode(undefined, PRACTICE), { type: "endPractice" }],
] as const)
  test(`ROULETTEの開始の印は、${name}後には立っていない`, () => {
    const { state, host, finish, start } = setup();
    start(settings);
    assert.equal(state.floor.started, true);
    if (back.type !== "endPractice") finish();
    host.send(
      (back.type === "returnToFloor"
        ? { ...back, transitionId: state.floor.transitionId }
        : back) as RoomCommand,
    );
    assert.equal(state.room?.phase, "waiting");
    assert.ok(!state.floor.started);
  });

test("ROULETTEの結果の画面では、設定の変更を断り、フロアの設定は変わらない", () => {
  const { state, host, finish, start } = setup();
  start(simple);
  finish();
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings: DEFAULT_GAME_SETTINGS,
  });
  assert.deepEqual(host.messages.at(-1), rejected);
  assert.deepEqual(state.floor.settings, simple);
});

test("SPLENDERとROULETTEのルール設定と練習の決まりは、ゲームをまたいで混ざらない", () => {
  const { state, host, enter, update, returnToFloor, finish, start } = setup();
  const addNpc = () => {
    host.send({ type: "addNpc" });
    assert.notDeepEqual(host.messages.at(-1), rejected);
    assert.equal(Object.keys(state.npcs ?? {}).length, 1);
  };

  // ROULETTE の設定を残して待機に戻り、SPLENDER に入る。
  start({ ...simple, variant: "american" });
  finish();
  host.send({ type: "returnToWaiting" });
  assert.equal(state.floor.phase, "floor");
  enter("splender-roulette");
  assert.equal(readGameSettings(state.floor.settings), null);
  addNpc();

  // SPLENDER の設定を変えてフロアに戻ると、ROULETTE は既定の設定になる。
  const splender = { ...defaultSplenderSettings(), target: 20 };
  update("splender-roulette", splender);
  assert.deepEqual(state.floor.settings, splender);
  returnToFloor();
  assert.deepEqual(state.floor.settings, DEFAULT_GAME_SETTINGS);

  // ROULETTE が練習の設定のまま、SPLENDER に入る。
  const practice = selectGameMode(undefined, PRACTICE);
  state.room = { phase: "waiting", settings: practice };
  state.floor = { ...state.floor, settings: practice };
  enter("splender-roulette");
  addNpc();
});

test("SPLENDERへの移動に失敗しても、残していた盤の区分は消えない", () => {
  const { state, host, enter, start } = setup();
  start({ ...selectGameMode(undefined, PRACTICE), variant: "american" });
  host.send({ type: "endPractice" } as unknown as RoomCommand);
  assert.equal(state.floor.phase, "floor");
  const transitionId = state.floor.transitionId + 1;
  host.send({ type: "enterGame", gameId: "splender-roulette", transitionId });
  host.send({ type: "gameFailed", transitionId });
  assert.equal(state.floor.status, "failed");
  enter("roulette");
  assert.equal(readGameSettings(state.floor.settings)?.variant, "american");
});
