import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { rouletteRoom, waitingRouletteState } from "./helpers/roulette-room.ts";
import {
  canClosePracticeBets,
  confirmPracticeBet,
  continuePractice,
  endPracticeSettings,
  startPractice,
} from "../../server/core/games/roulette/modes/practice/rules.ts";
import { startGameMode } from "../../server/core/games/roulette/modes/registry.ts";
import {
  DEFAULT_GAME_SETTINGS,
  GAME_MODES,
  selectGameMode,
  type GameSettings,
} from "../../shared/games/roulette/settings.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import type { RoomCommand } from "../../shared/protocol.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";
import { chipValue } from "../../shared/games/common/state/chip-exchange.ts";

const completedSpin: WheelPhysicsState = {
  elapsed: 20,
  spinning: false,
  finished: true,
  result: 0,
  ball: { x: 0.26, y: 0.05, z: 0 },
  ballRotation: { x: 0, y: 0, z: 0, w: 1 },
  ballSpeed: 0,
  rotorAngle: 0.2,
  rotorSpeed: 0,
  localRadius: 0.26,
  relativeSpeed: 0,
};

function game() {
  const token = crypto.randomUUID();
  let now = 100;
  let due: { time: number; run: () => void } | undefined;
  const spins: number[] = [];
  const state = waitingRouletteState(token);
  const match = rouletteRoom({
    state,
    now: () => now,
    random: () => 0,
    driver: {
      after(delay, run) {
        const pending = { time: now + delay, run };
        due = pending;
        return () => {
          if (due === pending) due = undefined;
        };
      },
      playRound(id) {
        spins.push(id);
      },
    },
  });
  const { room } = match;

  function connect(joinToken?: string) {
    const { messages, request: receive, disconnect } = match.connect(joinToken);
    const last = () => messages.at(-1);
    const snapshot = () => {
      const delivered = [...messages]
        .reverse()
        .find((message) => message.type === "state" || message.type === "joined");
      assert.ok(delivered);
      return delivered.state;
    };
    const send = (command: RoomCommand) => receive({ ...command, roundId: snapshot().round.id });
    const joined = last();
    return { joined, last, snapshot, send, receive, disconnect };
  }

  return {
    room,
    state,
    spins,
    connect,
    host: connect(token),
    elapse(ms: number) {
      now += ms;
      if (due && now >= due.time) due.run();
    },
    showResult() {
      const id = state.round.id;
      assert.equal(room.advance("spin")?.phase, "spinning");
      room.publishWheel(id, completedSpin);
      assert.equal(room.advance("result")?.phase, "result");
      room.beginSettlement();
      return id;
    },
  };
}

test("ゲームモードを共通のサーバー登録経由で開始する", () => {
  const modes = GAME_MODES.map((mode) => selectGameMode(undefined, mode));
  const started = modes.map((settings) => startGameMode(settings, ["red", "blue", "green"], 100));
  assert.deepEqual(
    started.filter((entry) => entry.kind === "match").map(({ mode }) => mode),
    modes.filter(({ mode }) => mode !== "practice").map(({ mode }) => mode),
  );
  const practice = started.find((entry) => entry.kind === "practice");
  assert.deepEqual(practice?.practice, { confirmed: [], roundNumber: 1 });
});

test("練習モードのルールで確定・続行・終了を管理し、選んだホイールを維持する", () => {
  const { practice } = startPractice();
  const first = confirmPracticeBet(practice, "red");
  assert.ok(first);
  assert.equal(confirmPracticeBet(first, "red"), null);
  assert.equal(canClosePracticeBets(first, ["red", "blue"], "open"), false);
  const everyone = confirmPracticeBet(first, "blue");
  assert.ok(everyone);
  assert.equal(canClosePracticeBets(everyone, ["red", "blue"], "open"), true);
  assert.equal(canClosePracticeBets(everyone, ["red", "blue"], "spinning"), false);
  assert.deepEqual(continuePractice(everyone), { confirmed: [], roundNumber: 2 });
  assert.deepEqual(endPracticeSettings({ ...DEFAULT_GAME_SETTINGS, variant: "jewelry" }), {
    ...DEFAULT_GAME_SETTINGS,
    variant: "jewelry",
  });
});

test("練習モードは時間と保有コインの制限がなく、共通精算後に繰り返す", () => {
  const { host, connect, state, spins, elapse, showResult } = game();
  const settings = { mode: "practice", values: {} } as const;
  host.send({ type: "updateSelectedGameSettings", gameId: "roulette", settings });
  host.send({ type: "startGame" });
  assert.equal(host.last()?.type, "error");
  const guest = connect();
  host.send({ type: "startGame" });
  const opening = host.snapshot().held;
  elapse(7_200_000);
  assert.equal(state.round.phase, "open");
  assert.equal(state.deathmatch, undefined);
  host.send({ type: "place", betId: "invalid", values: [1000] });
  assert.equal(host.last()?.type, "error");
  host.send({ type: "place", betId: "straight:0", values: [1000, 1000, 1000] });
  assert.equal(state.ledger.bets.length, 3);
  assert.deepEqual(host.snapshot().held, opening);
  host.send({ type: "undo" });
  assert.equal(state.ledger.bets.length, 0);
  assert.deepEqual(host.snapshot().held, opening);
  host.send({ type: "place", betId: "straight:0", values: [1000, 1000, 1000] });
  host.send({ type: "confirmBet" });
  host.send({ type: "undo" });
  assert.equal(host.last()?.type, "error");
  assert.deepEqual(spins, []);
  guest.send({ type: "confirmBet" });
  assert.equal(spins.length, 1);
  const roundId = showResult();
  const payout = state.settlement?.winning[0]?.players[0];
  assert.equal(payout?.amount, 105_000);
  host.receive({ type: "settlementDone", roundId });
  guest.receive({ type: "settlementDone", roundId });
  assert.deepEqual(host.snapshot().practice, { confirmed: [], roundNumber: 2, playerCount: 2 });
  assert.deepEqual(host.snapshot().held, opening);
  assert.equal(state.ledger.bets.length, 0);
});

test("ホストだけが回転中の練習を終了し、同じ部屋で新しいDEATH MATCHを始められる", () => {
  const { host, connect, state, room } = game();
  const guest = connect();
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings: { mode: "practice", values: {} },
  });
  host.send({ type: "startGame" });
  guest.receive({ type: "endPractice" });
  assert.equal(guest.last()?.type, "error");
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  assert.equal(room.advance("spin")?.phase, "spinning");
  const oldRoundId = state.round.id;
  host.receive({ type: "endPractice" });
  assert.equal(state.practice, undefined);
  assert.equal(state.room?.phase, "waiting");
  assert.equal(state.settlement, null);
  room.publishWheel(oldRoundId, completedSpin);
  assert.equal(state.wheel, null);
  assert.deepEqual(guest.snapshot().players, ["red", "blue"]);
  host.send({ type: "startGame" });
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(chipValue(host.snapshot().held), DEFAULT_GAME_SETTINGS.values.initialFunds);
  host.send({ type: "place", betId: "straight:0", values: [1000, 1000, 1000] });
  assert.equal(host.last()?.type, "error");
});

test("配当中に練習を終了すると計画を破棄し、遅れて届く完了通知を無視する", () => {
  const { host, connect, state, room, showResult } = game();
  const guest = connect();
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings: { mode: "practice", values: {} },
  });
  host.send({ type: "startGame" });
  host.send({ type: "place", betId: "straight:0", values: [1000] });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  const roundId = showResult();
  assert.ok(state.settlement?.winning.length);
  host.receive({ type: "endPractice" });
  guest.receive({ type: "settlementDone", roundId });
  room.expireSettlement(roundId);
  assert.equal(state.room?.phase, "waiting");
  assert.equal(state.round.id, roundId + 1);
  assert.equal(state.practice, undefined);
  assert.equal(state.settlement, null);
  assert.deepEqual(state.ledger.bets, []);
  assert.equal(chipValue(host.snapshot().held), 0);
});

function startedPractice(guests: number) {
  const played = game();
  const joined = Array.from({ length: guests }, () => played.connect());
  played.host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings: { mode: "practice", values: {} },
  });
  played.host.send({ type: "startGame" });
  const tokens = joined.map((guest) => {
    assert.ok(guest.joined?.type === "joined");
    return guest.joined.token;
  });
  return { ...played, guests: joined, tokens };
}

test("練習で切断した人がいても、接続中の全員がBETを確定すると締め切る", () => {
  const { host, guests, state, spins } = startedPractice(1);
  guests[0]!.disconnect();
  assert.equal(state.round.phase, "open");
  host.send({ type: "confirmBet" });
  assert.equal(state.round.phase, "closed");
  assert.equal(spins.length, 1);
});

test("練習で確定を待たれている人が切断すると、その時点で締め切る", () => {
  const { host, guests, state, spins } = startedPractice(1);
  host.send({ type: "confirmBet" });
  assert.equal(state.round.phase, "open");
  guests[0]!.disconnect();
  assert.equal(state.round.phase, "closed");
  assert.equal(spins.length, 1);
});

test("練習で切断した人が受付中に戻ると、その人の確定も待つ", () => {
  const { host, guests, tokens, connect, state, spins } = startedPractice(2);
  guests[0]!.disconnect();
  const back = connect(tokens[0]);
  host.send({ type: "confirmBet" });
  guests[1]!.send({ type: "confirmBet" });
  assert.equal(state.round.phase, "open");
  back.send({ type: "confirmBet" });
  assert.equal(spins.length, 1);
});

test("練習で接続中の人がいなくなっても、締め切らない", () => {
  const { host, guests, state, spins } = startedPractice(1);
  guests[0]!.disconnect();
  host.disconnect();
  assert.equal(state.round.phase, "open");
  assert.deepEqual(spins, []);
});

test("練習で切断した人が置いたBETは、そのラウンドに残る", () => {
  const { host, guests, state } = startedPractice(1);
  guests[0]!.send({ type: "place", betId: "straight:0", values: [1000] });
  guests[0]!.disconnect();
  host.send({ type: "confirmBet" });
  assert.equal(state.round.phase, "closed");
  assert.deepEqual(
    state.ledger.bets.map((bet) => bet.owner),
    ["blue"],
  );
});

/** ホストとゲストがROULETTEに入り、待機画面を開いた状態にする。 */
function enteredWaiting() {
  const played = game();
  const guest = played.connect();
  const enter = () => {
    const transitionId = played.state.floor.transitionId + 1;
    played.host.send({ type: "enterGame", gameId: "roulette", transitionId });
    played.host.send({ type: "gameReady", transitionId });
    guest.send({ type: "gameReady", transitionId });
    assert.equal(played.state.floor.phase, "game");
  };
  enter();
  return { ...played, guest, enter };
}

const update = (settings: GameSettings): RoomCommand => ({
  type: "updateSelectedGameSettings",
  gameId: "roulette",
  settings,
});

test("練習を選ぶと、NPCが外れて、追加できない", () => {
  const { host, guest, state } = enteredWaiting();
  host.send({ type: "addNpc" });
  assert.equal(host.snapshot().players?.length, 3);
  host.send(update(selectGameMode(undefined, PRACTICE)));
  assert.equal(state.npcs, undefined);
  assert.equal(guest.snapshot().npcs, undefined);
  assert.equal(guest.snapshot().players?.length, 2);
  host.send({ type: "addNpc" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.equal(state.npcs, undefined);
});

test("練習を終了して入り直した待機画面には、盤の区分を残した設定が出る", () => {
  const { host, guest, state, enter } = enteredWaiting();
  host.send(update({ ...selectGameMode(undefined, PRACTICE), variant: "american" }));
  host.send({ type: "startGame" });
  assert.equal(state.practice?.roundNumber, 1);
  host.receive({ type: "endPractice" });
  assert.equal(state.floor.phase, "floor");
  enter();
  for (const client of [host, guest]) {
    assert.equal(client.snapshot().room?.phase, "waiting");
    assert.deepEqual(client.snapshot().floor?.settings, {
      ...DEFAULT_GAME_SETTINGS,
      variant: "american",
    });
  }
});

const chips = (count: number) => Array<5>(count).fill(5);
const limitError = { type: "error", code: "chip_limit" };

test("練習では、1人50枚まで盤に置ける", () => {
  const { host, state } = startedPractice(1);
  host.send({ type: "place", betId: "straight:0", values: chips(50) });
  assert.equal(state.ledger.bets.length, 50);
});

test("練習で51枚目を置く操作は拒否され、盤のチップは増えない", () => {
  const { host, state } = startedPractice(1);
  host.send({ type: "place", betId: "straight:0", values: chips(50) });
  host.send({ type: "place", betId: "straight:1", values: chips(1) });
  assert.deepEqual(host.last(), limitError);
  assert.equal(state.ledger.bets.length, 50);
});

test("練習で一度に置いて50枚を超える場合は、操作全体を拒否する", () => {
  const { host, state } = startedPractice(1);
  host.send({ type: "place", betId: "straight:0", values: chips(48) });
  host.send({ type: "place", betId: "straight:1", values: chips(3) });
  assert.deepEqual(host.last(), limitError);
  assert.equal(state.ledger.bets.length, 48);
});

test("練習で上限まで置いた後でも、1つ戻すとまた置ける", () => {
  const { host, state } = startedPractice(1);
  host.send({ type: "place", betId: "straight:0", values: chips(50) });
  host.send({ type: "undo" });
  host.send({ type: "place", betId: "straight:1", values: chips(1) });
  assert.equal(state.ledger.bets.length, 1);
  assert.equal(state.ledger.bets[0]?.betId, "straight:1");
});

test("練習のチップの上限は、1人ずつ数える", () => {
  const { host, guests, state } = startedPractice(1);
  host.send({ type: "place", betId: "straight:0", values: chips(50) });
  guests[0]!.send({ type: "place", betId: "straight:0", values: chips(50) });
  assert.equal(state.ledger.bets.length, 100);
});
