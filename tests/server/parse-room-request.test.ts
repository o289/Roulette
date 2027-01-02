import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { parseRoomRequest } from "../../server/core/websocket/handle-message.ts";
import { parseRouletteRequest } from "../../server/core/websocket/parse-roulette-request.ts";
import { roundAlarmDelay } from "../../server/prod/roulette-alarm.ts";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { ViewRequest as RoomRequest } from "./helpers/roulette-view.ts";
import {
  BET_CLOSE_MS,
  MAX_SETTLEMENT_WAIT_MS,
  RESULT_REVEAL_MS,
} from "../../shared/round-timing.ts";

const read = (message: unknown) => parseRoomRequest(JSON.stringify(message));
const roundId = 3;

const accepted: RoomRequest[] = [
  { type: "join" },
  { type: "join", token: "00000000-0000-4000-8000-000000000000" },
  { type: "leave" },
  { type: "leave", roundId },
  { type: "abortMatch" },
  { type: "enterGame", roundId, gameId: "roulette", transitionId: 0 },
  { type: "startSelectedGame", roundId, gameId: "roulette" },
  { type: "updateSelectedGameSettings", roundId, gameId: "roulette", settings: { a: 1 } },
  { type: "gameReady", roundId, transitionId: 1 },
  { type: "gameFailed", roundId, transitionId: 1 },
  { type: "returnToFloor", roundId, transitionId: 1 },
  { type: "startGame", roundId },
  { type: "rematch", roundId },
  { type: "returnToWaiting", roundId },
  { type: "returnToSettings", roundId },
  { type: "addNpc", roundId },
  { type: "removeNpc", roundId, owner: "blue" },
  { type: "configureNpc", roundId, owner: "blue", preference: "random" },
  {
    type: "updateSelectedGameSettings",
    roundId,
    gameId: "roulette",
    settings: DEFAULT_GAME_SETTINGS,
  },
];

/** 卓が受ける命令。共通の部屋は読み取らない。 */
const tableRequests: RoomRequest[] = [
  { type: "place", roundId, betId: "straight:1", values: [5, 10] },
  { type: "undo", roundId },
  { type: "start", roundId },
  { type: "confirmBet", roundId },
  { type: "settlementDone", roundId },
  { type: "selectBluffVote", roundId, choice: null },
  { type: "selectBluffVote", roundId, choice: "blue" },
  { type: "confirmBluffVote", roundId },
  { type: "closeBluffVote", roundId },
  { type: "exchange", roundId, from: 100, to: 10, count: 2 },
];

test("画面が送る命令は、そのまま読み取る", () => {
  for (const request of accepted) assert.deepEqual(read(request), request, request.type);
});

const readTable = (message: { type: string; roundId?: unknown }) =>
  parseRouletteRequest(message, typeof message.roundId === "number" ? message.roundId : null);

test("画面が卓へ送る命令は、卓がそのまま読み取り、共通の部屋は読み取らない", () => {
  for (const request of tableRequests) {
    assert.deepEqual(readTable(request as never), request, request.type);
    assert.equal(read(request), null, request.type);
  }
});

test("形が違う命令は、読み取らない", () => {
  const rejected: unknown[] = [
    null,
    { type: "unknown", roundId },
    { type: "join", token: "short" },
    { type: "leave", roundId: "3" },
    { type: "enterGame", roundId, gameId: "nothing", transitionId: 0 },
    { type: "enterGame", roundId, gameId: "roulette", transitionId: -1 },
    { type: "updateSelectedGameSettings", roundId, gameId: "roulette" },
    { type: "gameReady", roundId },
    { type: "startGame", roundId, settings: {} },
    { type: "removeNpc", roundId, owner: "nobody" },
    { type: "configureNpc", roundId, owner: "blue", preference: "none" },
    { type: "updateSettings", roundId, settings: {} },
    // 消した命令は、正しい設定を付けても読み取らない。
    { type: "updateSettings", roundId, settings: DEFAULT_GAME_SETTINGS },
    { type: "endPractice" },
    { type: "addNpc" },
  ];
  for (const request of rejected) assert.equal(read(request), null, JSON.stringify(request));
  for (const request of [
    { type: "place", roundId, betId: "straight:1", values: [] },
    { type: "selectBluffVote", roundId, choice: "nobody" },
    { type: "exchange", roundId, from: 100, to: 3 },
    { type: "undo" },
  ])
    assert.equal(readTable(request), null, JSON.stringify(request));
  assert.equal(parseRoomRequest("{"), null);
});

test("本番の予約の待ち時間は、段階ごとに決まっている", () => {
  assert.equal(roundAlarmDelay("closed"), BET_CLOSE_MS + 1_000);
  assert.equal(roundAlarmDelay("spinning"), 55_000);
  assert.equal(roundAlarmDelay("result"), RESULT_REVEAL_MS + 1_000);
  assert.equal(roundAlarmDelay("settling"), MAX_SETTLEMENT_WAIT_MS);
  assert.equal(roundAlarmDelay("open"), undefined);
});
