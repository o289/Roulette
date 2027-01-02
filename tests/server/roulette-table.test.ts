// ROULETTE の卓(専用の部屋)の、参加者と命令の決まり(#247)。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { rouletteRoom, waitingRouletteState } from "./helpers/roulette-room.ts";
import {
  BLUE_TOKEN,
  RED_TOKEN,
  commonWithTable,
  enter,
  rouletteTable,
  simpleSettings,
  withoutTime,
} from "./helpers/roulette-table.ts";

const BET = "straight:1";
const place = { type: "place", betId: BET, values: [100] };

test("ROULETTEの卓は、共通の部屋で決まった参加者だけを合言葉の席に座らせる", () => {
  const { table } = rouletteTable();
  assert.equal(enter(table, BLUE_TOKEN).latest().owner, "blue");
  assert.equal(enter(table, RED_TOKEN).latest().owner, "red");
  for (const token of [undefined, "33333333-3333-4333-8333-333333333333"]) {
    const outsider = enter(table, token);
    assert.deepEqual(
      outsider.sent.map((notice) => notice.type),
      ["error"],
    );
  }
});

test("ROULETTEの卓は、同じ合言葉の新しい接続に席を渡し、古い接続の命令と切断を無視する", () => {
  const { table, state } = rouletteTable({ settings: selectGameMode(undefined, PRACTICE) });
  const old = enter(table, BLUE_TOKEN);
  const next = enter(table, BLUE_TOKEN);
  assert.equal(next.latest().owner, "blue");
  const received = old.sent.length;
  old.request({ ...place, roundId: state.round.id });
  assert.equal(state.ledger.bets.length, 0);
  old.disconnect();
  next.send(place);
  assert.equal(state.ledger.bets.length, 1);
  assert.equal(next.latest().bets.length, 1);
  assert.equal(old.sent.length, received);
});

test("ROULETTEの卓は、命令の返事の印を、命令した人にだけ付ける", () => {
  const { table } = rouletteTable({ settings: selectGameMode(undefined, PRACTICE) });
  const red = enter(table, RED_TOKEN);
  const blue = enter(table, BLUE_TOKEN);
  red.send(place);
  assert.equal(red.last()?.accepted, "place");
  assert.equal(blue.last()?.type, "state");
  assert.equal(blue.last()?.accepted, undefined);
  // 印は次の配信に残らない。
  blue.send(place);
  assert.equal(red.last()?.accepted, undefined);
  assert.equal(blue.last()?.accepted, "place");
});

test("共通の部屋は、BETなどROULETTEだけの命令を受け付けない", () => {
  const game = commonWithTable();
  game.start(selectGameMode(undefined, PRACTICE));
  const seat = game.table(game.host);
  const before = withoutTime(seat.latest());
  for (const command of [
    place,
    { type: "undo" },
    { type: "start" },
    { type: "confirmBet" },
    { type: "exchange", from: 100, to: 10 },
    { type: "selectBluffVote", choice: null },
    { type: "confirmBluffVote" },
    { type: "closeBluffVote" },
    { type: "settlementDone" },
  ]) {
    const count = game.host.sent.length;
    game.host.send(command);
    assert.equal(game.host.sent.length, count + 1, command.type);
    assert.equal(game.host.last()?.type, "error", command.type);
  }
  assert.deepEqual(withoutTime(game.table(game.host).latest()), before);
  assert.ok(!("bets" in game.host.latest()), "共通の部屋の状態に、BETがある");
});

test("順位戦の再戦では、ROULETTEの卓はNPCの性格を引き継ぎ、つながっている人の接続を切らない", () => {
  const token = crypto.randomUUID();
  const state = waitingRouletteState(token);
  const game = rouletteRoom({
    state,
    npcRandom: () => 0.2,
    driver: { after: () => () => {}, playRound() {}, cancelRound() {} },
  });
  const host = game.connect(token);
  const guest = game.connect();
  host.send({ type: "updateSelectedGameSettings", gameId: "roulette", settings: simpleSettings });
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  const npcs = state.deathmatch!.npcs;
  assert.ok(Object.values(npcs!)[0]!.personality);
  state.room = { ...state.room!, phase: "finished" };
  state.round = { id: state.round.id, phase: "finished" };
  const before = guest.messages.length;
  host.send({ type: "rematch" });
  assert.equal(state.room?.phase, "playing");
  assert.deepEqual(state.deathmatch!.npcs, npcs);
  const received = guest.messages.slice(before);
  assert.ok(received.length, "再戦の状態が届いていない");
  assert.ok(
    received.every((message) => message.type === "state"),
    "入り直しになっている",
  );
  // 同じ接続のまま、卓の命令が届く。
  guest.send(place);
  assert.equal(state.ledger.bets.filter((bet) => bet.owner === "blue").length, 1);
});

for (const [name, settings] of [
  ["順位戦", simpleSettings],
  ["脱落戦", selectGameMode(undefined, DEATHMATCH)],
  ["練習", selectGameMode(undefined, PRACTICE)],
] as const)
  test(`試合中に開始や再戦が届いても断り、卓の試合と手持ちは変わらない(${name})`, () => {
    const game = commonWithTable();
    game.start(settings);
    const seat = game.table(game.guest);
    seat.send(place);
    const before = withoutTime(seat.latest());
    for (const command of [
      { type: "startGame" },
      { type: "startSelectedGame", gameId: "roulette" },
      { type: "rematch" },
    ]) {
      game.host.send(command);
      assert.deepEqual(game.host.last(), { type: "error", code: "rejected" }, command.type);
    }
    assert.deepEqual(withoutTime(game.table(game.guest).latest()), before);
  });
