import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { rouletteRoom, waitingRouletteState } from "./helpers/roulette-room.ts";
import { rankPlayers } from "../../server/core/games/roulette/modes/ranked/rules.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { selectGameMode, readGameSettings } from "../../shared/games/roulette/settings.ts";
import { closeBetting } from "../../server/core/games/roulette/modes/deathmatch/rules.ts";
import {
  ELIMINATION_MS,
  FINAL_ROUND_MS,
  SHOWDOWN_MS,
  STANDINGS_MS,
} from "../../shared/round-timing.ts";
import type { ViewMessage as RoomMessage } from "./helpers/roulette-room.ts";
import { createPlayerRound } from "../../shared/games/common/state/player-chip-wallet.ts";
import { chooseSimplePlan } from "../../server/core/games/roulette/modes/simple/npc-strategy.ts";

const defaults = selectGameMode(undefined, SIMPLE);
const redBet = "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36";

function setup() {
  let time = 10;
  const token = crypto.randomUUID();
  const pending = new Map<() => void, number>();
  const state = waitingRouletteState(token);
  const match = rouletteRoom({
    state,
    now: () => time,
    random: () => 0.1,
    npcRandom: () => 0.265,
    driver: {
      after(delay, run) {
        pending.set(run, time + delay);
        return () => pending.delete(run);
      },
      playRound() {},
    },
  });
  const { room } = match;
  function advance(ms: number) {
    const end = time + ms;
    for (;;) {
      const next = [...pending].sort(([, a], [, b]) => a - b)[0];
      if (!next || next[1] > end) break;
      time = next[1];
      pending.delete(next[0]);
      next[0]();
    }
    time = end;
  }
  function connect(session?: string) {
    const { messages, request, send, disconnect } = match.connect(session);
    const [joined] = messages;
    return {
      joined,
      token: joined?.type === "joined" ? joined.token : undefined,
      request,
      last: () => messages.at(-1),
      send,
      disconnect,
    };
  }
  function settle(number: number) {
    const id = state.round.id;
    room.advance("spin");
    room.publishWheel(id, {
      elapsed: 25,
      finished: true,
      spinning: false,
      result: number,
      ball: { x: 0.26, y: 0.05, z: 0 },
      ballRotation: { x: 0, y: 0, z: 0, w: 1 },
      ballSpeed: 0,
      rotorAngle: 0.2,
      rotorSpeed: 0,
      localRadius: 0.26,
      relativeSpeed: 0,
    });
    room.advance("result");
    room.beginSettlement();
    room.expireSettlement(id);
    return id;
  }
  const host = connect(token);
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings: { ...defaults, values: { ...defaults.values, rounds: 3, betDurationSeconds: 15 } },
  });
  return { host, connect, room, state, pending, advance, settle, time: () => time };
}

test("SIMPLE設定は対応する3種類のホイールを使い、既定の10ラウンドで始まる", () => {
  assert.equal(defaults.values.rounds, 10);
  for (const variant of ["european", "american", "jewelry"] as const) {
    assert.deepEqual(readGameSettings({ ...defaults, variant }), { ...defaults, variant });
  }
  assert.equal(readGameSettings({ ...defaults, values: { ...defaults.values, rounds: 4 } }), null);
});

test("SIMPLEは精算後に順位を更新し、最終ラウンド後に全時間のカウントダウンを与える", () => {
  const { host, connect, state, advance, settle, time } = setup();
  const guest = connect();
  host.send({ type: "startGame" });
  const bet = () => {
    for (const player of [host, guest]) {
      player.send({ type: "place", betId: redBet, values: [100, 100, 100] });
      player.send({ type: "confirmBet" });
    }
    assert.equal(state.round.phase, "closed");
  };
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 5000);
  bet();
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 5000);
  settle(1);
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 5300);
  assert.equal(state.deathmatch?.competition?.presentation?.kind, "standings");
  advance(STANDINGS_MS);
  bet();
  settle(1);
  advance(STANDINGS_MS);
  assert.equal(state.deathmatch?.competition?.presentation?.kind, "finalRound");
  assert.equal(state.deathmatch?.endsAt, null);
  host.send({ type: "place", betId: redBet, values: [100] });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  advance(FINAL_ROUND_MS);
  assert.equal(state.deathmatch?.endsAt, time() + 15000);
  assert.equal(state.deathmatch?.roundNumber, 3);
  assert.equal(state.deathmatch?.minimumBet, 250);
  bet();
  settle(1);
  advance(STANDINGS_MS);
  assert.equal((state.round as { phase: string }).phase, "finished");
  assert.deepEqual(state.deathmatch?.result, { kind: "draw", winners: ["red", "blue"] });
  assert.equal(state.deathmatch?.competition?.settledRounds, 3);
  assert.ok(state.statistics?.maxPayout);
  assert.equal(state.deathmatch?.players.blue?.totalBet, 900);
});

test("資産が少ない場合は不足分だけ賭け、残高が正なら生存する", () => {
  const { host, connect, state } = setup();
  connect();
  host.send({ type: "startGame" });
  state.ledger = createPlayerRound((owner) =>
    owner === "red"
      ? { 2.5: 0, 5: 1, 10: 3, 25: 0, 100: 0, 500: 0, 1000: 0 }
      : state.ledger.wallets[owner].held,
  );
  const prior = state.deathmatch!;
  const match = {
    ...prior,
    players: { ...prior.players, red: { ...prior.players.red!, assets: 35 } },
  };
  const closed = closeBetting(match, state.ledger, () => 0);
  assert.equal(closed?.match.players.red?.stake, 35);
  assert.equal(closed?.match.players.red?.autoBet, 35);
  const npc = chooseSimplePlan(
    { match, owner: "red", bets: [], variant: "jewelry", personality: "strategic", now: 20 },
    () => 0.3,
    30,
    () => true,
  );
  assert.equal(
    npc?.best.wagers.reduce((sum, { amount }) => sum + amount, 0),
    35,
  );
});

test("再戦ではNPC設定を保ち、古い退出要求を拒否し、参加者と結果を初期化する", () => {
  const { host, state, connect, advance, settle } = setup();
  const guest = connect();
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  const oldNpc = state.npcs?.green?.personality;
  state.deathmatch = {
    ...state.deathmatch!,
    players: {
      ...state.deathmatch!.players,
      red: { ...state.deathmatch!.players.red!, assets: 100 },
      blue: { ...state.deathmatch!.players.blue!, assets: 100 },
      green: { ...state.deathmatch!.players.green!, assets: 100 },
    },
  };
  state.ledger = createPlayerRound(() => ({ 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 1, 500: 0, 1000: 0 }));
  host.send({ type: "place", betId: "straight:1", values: [100] });
  guest.send({ type: "place", betId: "straight:2", values: [100] });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  advance(15000);
  const old = settle(1);
  advance(ELIMINATION_MS + SHOWDOWN_MS + STANDINGS_MS);
  assert.equal(state.round.phase, "finished");
  guest.send({ type: "rematch" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  guest.request({ type: "leave", roundId: old });
  host.send({ type: "rematch" });
  assert.equal((state.round as { phase: string }).phase, "open");
  assert.equal(state.npcs?.green?.personality, oldNpc);
  assert.deepEqual(Object.keys(state.deathmatch!.players).sort(), ["green", "red"]);
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.deathmatch?.result, null);
  assert.equal(state.deathmatch?.players.red?.assets, 5000);
  assert.equal(state.deathmatch?.players.green?.totalBet, 0);
  host.request({ type: "leave", roundId: old });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.equal(rankPlayers(state.deathmatch!).length, 2);
});

/** 3人で3ラウンドを遊び、順位戦の結果の画面まで進める。 */
function rankedResults() {
  const table = setup();
  const players = [table.host, table.connect(), table.connect()] as const;
  table.host.send({ type: "startGame" });
  for (let round = 1; round <= 3; round++) {
    for (const player of players) {
      player.send({ type: "place", betId: redBet, values: [100, 100, 100] });
      player.send({ type: "confirmBet" });
    }
    table.settle(1);
    table.advance(STANDINGS_MS);
    if (round === 2) table.advance(FINAL_ROUND_MS);
  }
  const [host, blue, green] = players;
  const results = seen(host);
  assert.equal(results.room?.phase, "finished");
  assert.equal(results.deathmatch?.competition?.settledRounds, 3);
  return { ...table, host, blue, green };
}

/** 最後に届いた状態。 */
function seen(player: { last(): RoomMessage | undefined }) {
  const message = player.last();
  assert.ok(message?.type === "state" || message?.type === "joined");
  return message.state;
}

test("順位戦の結果の画面でホストが退出すると、部屋は残り、次の人がホストになって再戦できる", () => {
  const { host, blue, green } = rankedResults();
  host.request({ type: "leave" });
  assert.deepEqual(host.last(), { type: "left" });
  for (const player of [blue, green]) {
    assert.equal(seen(player).host, "blue");
    assert.equal(seen(player).room?.phase, "finished");
  }
  assert.equal(seen(blue).role, "host");
  assert.equal(seen(green).role, "participant");

  blue.send({ type: "rematch" });
  for (const player of [blue, green]) {
    const next = seen(player);
    assert.equal(next.room?.phase, "playing");
    assert.equal(next.deathmatch?.roundNumber, 1);
    assert.deepEqual(Object.keys(next.deathmatch!.players).sort(), ["blue", "green"]);
  }
});

test("待機に戻る時に切断していた人は、同じ席に戻れる", () => {
  const { host, blue, connect } = rankedResults();
  blue.disconnect();
  assert.deepEqual(seen(host).players, ["red", "green"]);
  host.send({ type: "returnToWaiting" });
  assert.equal(seen(host).room?.phase, "waiting");
  // ほかの人が先に入っても、切断していた人の席は使われない。
  assert.equal(seen(connect()).owner, "black");

  const again = connect(blue.token);
  assert.equal(again.token, blue.token);
  assert.equal(seen(again).owner, "blue");
  assert.equal(seen(again).room?.phase, "waiting");
});

test("再戦の時に切断していた人の席は空き、次の試合には入らない", () => {
  const { host, blue, green, connect } = rankedResults();
  green.disconnect();
  host.send({ type: "rematch" });
  for (const player of [host, blue]) {
    const next = seen(player);
    assert.equal(next.room?.phase, "playing");
    assert.deepEqual(Object.keys(next.deathmatch!.players).sort(), ["blue", "red"]);
    assert.deepEqual(next.players, ["red", "blue"]);
  }
  // 席が空いているので、前の合言葉でも戻れない。試合中は新しく入ることもできない。
  assert.deepEqual(connect(green.token).joined, { type: "error", code: "full" });
});
