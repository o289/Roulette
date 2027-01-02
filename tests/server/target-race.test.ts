import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { TARGET_RACE } from "../../shared/games/roulette/modes/target-race.ts";
import {
  availableTargetAssets,
  cyclePreset,
  getGameMode,
  readGameSettings,
  selectGameMode,
} from "../../shared/games/roulette/settings.ts";
import { STANDINGS_MS } from "../../shared/round-timing.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { TARGET_RACE_RULES } from "../../server/core/games/roulette/modes/target-race/rules.ts";
import { chooseTargetRacePlan } from "../../server/core/games/roulette/modes/target-race/npc-strategy.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { closeBetting } from "../../server/core/games/roulette/modes/deathmatch/rules.ts";
import {
  countChips,
  createPlayerRound,
} from "../../shared/games/common/state/player-chip-wallet.ts";
import { makeDenominations } from "../../shared/games/common/state/roulette-settlement.ts";
import { getBoardBet } from "../../shared/games/common/board/board-model.ts";
import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import { NPC_PERSONALITIES } from "../../shared/games/common/npc.ts";

const defaults = selectGameMode(undefined, TARGET_RACE);
const settings = {
  ...defaults,
  values: { ...defaults.values, targetAssets: 10_000, minimumBet: 100, betDurationSeconds: 15 },
} as const;
const players = ["red", "blue", "green", "black"] as const;
const wallet = (amounts: Partial<Record<ChipOwner, number>>) =>
  createPlayerRound((owner) => countChips(makeDenominations(amounts[owner] ?? 0)));

function setup() {
  let now = 1000;
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  const room = createRoom(state, undefined, {
    now: () => now,
    random: () => 0.2,
    npcRandom: () => 0.3,
  });
  const pending = new Map<() => void, number>();
  room.bindRoundDriver({
    after(delay, callback) {
      pending.set(callback, now + delay);
      return () => {
        pending.delete(callback);
      };
    },
    playRound() {},
  });
  function tick(ms: number) {
    const end = now + ms;
    for (;;) {
      const entry = [...pending].sort((a, b) => a[1] - b[1])[0];
      if (!entry || entry[1] > end) break;
      now = entry[1];
      pending.delete(entry[0]);
      entry[0]();
    }
    now = end;
  }
  function connect(token?: string) {
    let last: RoomMessage | undefined;
    const connection = room.connect((message) => {
      last = message;
    });
    const request = (input: RoomRequest) => connection.receive(JSON.stringify(input));
    request({ type: "join", token });
    return {
      last: () => last,
      request,
      send: (command: RoomCommand) => request({ ...command, roundId: state.round.id }),
    };
  }
  const host = connect(token);
  const guest = connect();
  host.send({ type: "updateSettings", settings });
  function reveal(number: number) {
    const id = state.round.id;
    assert.ok(room.advance("spin"));
    room.publishWheel(id, {
      elapsed: 25,
      finished: true,
      spinning: false,
      result: number,
      ball: { x: 0.31, y: 0.05, z: 0 },
      ballRotation: { x: 0, y: 0, z: 0, w: 1 },
      rotorAngle: 0.2,
      rotorSpeed: 0,
      localRadius: 0.31,
      relativeSpeed: 0,
      ballSpeed: 0,
    });
    assert.ok(room.advance("result"));
    assert.ok(room.beginSettlement());
    return id;
  }
  return { room, state, host, guest, tick, reveal };
}

test("目標資産は初期資産より大きいプリセットだけを使い、無効化時に最小候補に戻る", () => {
  assert.equal(getGameMode("target-race"), TARGET_RACE);
  assert.equal(defaults.values.targetAssets, 20_000);
  assert.equal(Object.hasOwn(defaults.values, "rounds"), false);
  assert.deepEqual(availableTargetAssets(2500), [10_000, 20_000, 30_000, 50_000, 75_000, 100_000]);
  assert.deepEqual(availableTargetAssets(100_000), []);
  const smallGoal = cyclePreset(defaults, "targetAssets", -1);
  assert.deepEqual(smallGoal, {
    ...defaults,
    values: { ...defaults.values, targetAssets: 10_000 },
  });
  const raised = cyclePreset(smallGoal, "initialFunds", 1);
  assert.deepEqual(raised, {
    ...defaults,
    values: { ...defaults.values, initialFunds: 10_000, targetAssets: 20_000 },
  });
  const higher = cyclePreset(raised, "initialFunds", 1);
  assert.equal(higher.mode, "target-race");
  assert.equal(higher.values.targetAssets, 30_000);
  const wrapped = cyclePreset(higher, "targetAssets", -1);
  assert.equal(wrapped.mode, "target-race");
  assert.equal(wrapped.values.targetAssets, 100_000);
  assert.equal(
    readGameSettings({ ...defaults, values: { ...defaults.values, initialFunds: 20_000 } }),
    null,
  );
  assert.equal(
    readGameSettings({ ...defaults, values: { ...defaults.values, targetAssets: 15_000 } }),
    null,
  );
  for (const variant of ["european", "american", "jewelry"] as const) {
    assert.deepEqual(readGameSettings({ ...defaults, variant }), { ...defaults, variant });
  }
});

test("同時に目標へ到達した参加者は確定した資産、累計BETの順に比較する", () => {
  const started = TARGET_RACE_RULES.start(settings, players, 1);
  assert.equal(started.kind, "match");
  const playersWithTotals = {
    ...started.match.players,
    blue: { ...started.match.players.blue!, totalBet: 400 },
  };
  const match = { ...started.match, players: playersWithTotals };
  const cases = [
    { assets: { red: 10_000, blue: 9000, green: 4000 }, winners: ["red"] },
    { assets: { red: 12_500, blue: 11_000, green: 4000 }, winners: ["red"] },
    { assets: { red: 10_000, blue: 10_000, green: 4000 }, winners: ["blue"] },
    { assets: { red: 13_000, blue: 5000, green: 13_000 }, winners: ["red", "green"] },
  ];
  for (const example of cases) {
    const settled = TARGET_RACE_RULES.settle(settings, match, wallet(example.assets), 20, 10);
    assert.deepEqual(settled.result?.winners, example.winners);
    assert.equal(settled.players.red?.assets, example.assets.red);
    assert.deepEqual(
      settled.competition?.standings.filter(({ rank }) => rank === 1).map(({ owner }) => owner),
      example.winners,
    );
  }
});

test("ラウンド上限を設けず、最後に同時脱落した組だけを勝者候補とする", () => {
  const started = TARGET_RACE_RULES.start(settings, players, 1);
  assert.equal(started.kind, "match");
  const match = {
    ...started.match,
    roundNumber: 100,
    players: {
      ...started.match.players,
      red: { ...started.match.players.red!, assets: 0, eliminated: true, totalBet: 70_000 },
      blue: { ...started.match.players.blue!, totalBet: 220 },
      black: { ...started.match.players.black!, totalBet: 220 },
    },
  };
  const continuing = TARGET_RACE_RULES.settle(
    settings,
    match,
    wallet({ blue: 5000, green: 3500, black: 5 }),
    100,
    10,
  );
  assert.equal(continuing.result, null);
  assert.equal(continuing.players.black?.eliminated, false);
  assert.equal(continuing.competition?.settledRounds, 100);
  assert.deepEqual(
    TARGET_RACE_RULES.settle(settings, match, wallet({ black: 5 }), 100, 10).result?.winners,
    ["black"],
  );
  const allOut = TARGET_RACE_RULES.settle(settings, match, wallet({}), 100, 10);
  assert.deepEqual(allOut.result, { kind: "draw", winners: ["blue", "black"] });
  assert.equal(allOut.competition?.standings.find(({ owner }) => owner === "red")?.rank, 4);
});

test("ホストだけが有効な設定で開始でき、コイン精算を終えた時点で勝者を確定して再戦する", () => {
  const { room, state, host, guest, tick, reveal } = setup();
  guest.send({ type: "updateSettings", settings: defaults });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  host.send({
    type: "updateSettings",
    settings: { ...settings, values: { ...settings.values, initialFunds: 10_000 } },
  });
  assert.deepEqual(host.last(), { type: "error", code: "invalid" });
  host.send({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  host.send({ type: "gameReady", transitionId: 1 });
  guest.send({ type: "gameReady", transitionId: 1 });
  guest.send({ type: "startSelectedGame", gameId: "roulette" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  host.send({ type: "startSelectedGame", gameId: "roulette" });
  guest.send({ type: "updateSettings", settings: defaults });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  assert.equal(state.deathmatch?.players.red?.assets, 5000);
  host.send({ type: "place", betId: "straight:3", values: [100] });
  host.send({ type: "undo" });
  host.send({ type: "place", betId: "straight:1", values: [1000] });
  guest.send({ type: "place", betId: "straight:2", values: [100] });
  guest.send({ type: "confirmBet" });
  host.send({ type: "confirmBet" });
  const id = reveal(1);
  assert.equal(state.deathmatch?.result, null);
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 5000);
  room.expireSettlement(id);
  room.expireSettlement(id);
  assert.equal(state.deathmatch?.players.red?.assets, 40_000);
  assert.equal(state.deathmatch?.players.red?.totalBet, 1000);
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 40_000);
  assert.deepEqual(state.deathmatch?.result, { kind: "win", winners: ["red"] });
  tick(STANDINGS_MS);
  assert.equal(state.round.phase, "finished");
  guest.send({ type: "rematch" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  host.send({ type: "rematch" });
  guest.request({ type: "leave", roundId: id });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.deathmatch?.competition?.targetAssets, 10_000);
  assert.equal(state.deathmatch?.players.red?.assets, 5000);
  assert.equal(state.deathmatch?.players.red?.totalBet, 0);
});

test("全性格のNPCが3種類のホイールで有効な目標戦略を選んで賭けられる", () => {
  const started = TARGET_RACE_RULES.start(settings, players, 1);
  assert.equal(started.kind, "match");
  const match = {
    ...started.match,
    players: { ...started.match.players, red: { ...started.match.players.red!, assets: 9500 } },
  };
  for (const variant of ["european", "american", "jewelry"] as const) {
    for (const personality of Object.keys(
      NPC_PERSONALITIES,
    ) as (keyof typeof NPC_PERSONALITIES)[]) {
      const result = chooseTargetRacePlan(
        { match, variant, personality, owner: "red", bets: [], now: 1 },
        () => 0.37,
        42,
        () => true,
      );
      assert.ok(result);
      const stake = result.best.wagers.reduce((total, bet) => total + bet.amount, 0);
      assert.ok(stake >= 100 && stake <= 9500);
      assert.ok(result.best.wagers.every(({ betId }) => getBoardBet(betId, variant)));
    }
  }
  const almostEliminated = {
    ...match,
    players: { ...match.players, red: { ...match.players.red!, assets: 35 } },
  };
  const closed = closeBetting(
    almostEliminated,
    wallet({ red: 35, blue: 5000, green: 5000, black: 5000 }),
    () => 0.25,
    "jewelry",
  );
  assert.equal(closed?.match.players.red?.stake, 35);
  assert.equal(closed?.match.players.red?.eliminated, false);
});
