import assert from "node:assert/strict";
import test from "node:test";
import { BLUFF, BLUFF_TIMING } from "../../shared/game-modes/bluff.ts";
import { getGameMode, selectGameMode, readGameSettings } from "../../shared/game-modes/settings.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { ELIMINATION_MS, FINAL_ROUND_MS, STANDINGS_MS } from "../../shared/round-timing.ts";
import { SERVER_GAME_MODES } from "../../server/core/game-modes/registry.ts";
import {
  collectEvidence,
  distributeBluff,
  pickLiar,
  type BluffRound,
} from "../../server/core/game-modes/bluff/round.ts";
import { simulateBluffSpin } from "../../server/core/game-modes/bluff/spin.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createPlayerRound } from "../../src/game/state/player-chip-wallet.ts";
import { chipValue } from "../../src/game/state/chip-exchange.ts";
import { pocketOrder } from "../../shared/roulette.ts";

const settings = selectGameMode(undefined, BLUFF);
const roster = ["red", "blue", "green"] as const;

function setup(random = () => 0) {
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  let now = 1000;
  const pending = new Map<() => void, number>();
  const room = createRoom(state, undefined, { now: () => now, random, npcRandom: () => 0.2 });
  room.bindRoundDriver({
    after(delay, callback) {
      pending.set(callback, now + delay);
      return () => {
        pending.delete(callback);
      };
    },
    playRound() {},
    prepareBluff(id) {
      pending.set(() => room.acceptBluffSpin(id, { seed: 456789, pocket: 1 }), now);
    },
  });
  function tick(duration: number) {
    const end = now + duration;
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
    const log: RoomMessage[] = [];
    const connection = room.connect((message) => log.push(message));
    const request = (message: RoomRequest) => connection.receive(JSON.stringify(message));
    request({ type: "join", token });
    const joined = log[0];
    assert.equal(joined?.type, "joined");
    return {
      token: joined.token,
      request,
      disconnect: connection.disconnect,
      send: (command: RoomCommand) => request({ ...command, roundId: state.round.id }),
      last: () => log.at(-1),
      view: () => {
        const message = log
          .slice()
          .reverse()
          .find((entry) => entry.type === "state" || entry.type === "joined");
        return message?.state;
      },
    };
  }
  const host = connect(token);
  host.send({
    type: "updateSettings",
    settings: {
      ...settings,
      values: {
        ...settings.values,
        liarFrequency: 1,
        minimumBet: 100,
        rounds: 3,
        betDurationSeconds: 15,
      },
    },
  });
  function winningSpin() {
    assert.ok(room.advance("spin"));
    room.publishWheel(state.round.id, {
      elapsed: 27,
      finished: true,
      spinning: false,
      result: 1,
      rotorAngle: 1,
      rotorSpeed: 0,
      ballSpeed: 0,
      relativeSpeed: 0,
      localRadius: 0.31,
      ball: { x: 0.31, y: 0.05, z: 0 },
      ballRotation: { x: 0, y: 0, z: 0, w: 1 },
    });
    assert.ok(room.advance("result"));
    room.beginSettlement();
    assert.equal(state.round.phase, "bluffDiscussion");
    tick(BLUFF_TIMING.discussion);
    assert.equal(state.round.phase, "bluffVoting");
  }
  return { state, room, host, tick, connect, winningSpin };
}

test("3方式、SIMPLEのプリセット、RANDOMの既定値を登録する", () => {
  assert.equal(getGameMode("bluff"), BLUFF);
  assert.equal(settings.values.liarFrequency, 0);
  assert.equal(settings.values.rounds, 10);
  for (const variant of ["european", "american", "jewelry"] as const) {
    assert.deepEqual(readGameSettings({ ...settings, variant }), { ...settings, variant });
  }
  assert.equal(
    readGameSettings({ ...settings, values: { ...settings.values, liarFrequency: 2 } }),
    null,
  );
  assert.equal(
    pickLiar(roster, false, () => 0.75),
    null,
  );
  assert.equal(
    pickLiar(roster, false, () => 0.74),
    "green",
  );
  assert.equal(
    pickLiar(roster, true, () => 0.99),
    "green",
  );
});

test("役職・事前出目・投票先を本人にだけ渡し、全員確定から精算まで一度だけ進む", () => {
  const { state, room, host, tick, connect, winningSpin } = setup();
  let blue = connect();
  host.send({ type: "startGame" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  const green = connect();
  host.send({ type: "startGame" });
  tick(0);
  assert.equal(state.round.phase, "bluffRole");
  assert.equal(host.view()?.bluff?.stage, "role");
  assert.match(JSON.stringify(host.view()), /"pocket":1/);
  assert.doesNotMatch(JSON.stringify(blue.view()), /456789|"liar"|"pocket"/);
  blue.disconnect();
  blue = connect(blue.token);
  assert.doesNotMatch(JSON.stringify(blue.view()), /456789|"liar"|"pocket"/);
  host.send({ type: "place", betId: "straight:1", values: [100] });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  tick(BLUFF_TIMING.role);
  for (const [player, target] of [
    [host, 1],
    [blue, 1],
    [green, 2],
  ] as const) {
    player.send({ type: "place", betId: "straight:" + target, values: [100] });
    player.send({ type: "confirmBet" });
  }
  winningSpin();
  host.send({ type: "closeBluffVote" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  blue.send({ type: "selectBluffVote", choice: "blue" });
  assert.deepEqual(blue.last(), { type: "error", code: "rejected" });
  blue.send({ type: "selectBluffVote", choice: "red" });
  assert.doesNotMatch(JSON.stringify(host.view()?.bluff), /"choice"/);
  blue.send({ type: "confirmBluffVote" });
  blue.send({ type: "selectBluffVote", choice: null });
  assert.deepEqual(blue.last(), { type: "error", code: "rejected" });
  for (const player of [host, green]) {
    player.send({ type: "selectBluffVote", choice: null });
    player.send({ type: "confirmBluffVote" });
  }
  assert.equal(host.view()?.bluff?.stage, "votes");
  assert.doesNotMatch(JSON.stringify(host.view()?.bluff), /"liar"|"correct"/);
  tick(BLUFF_TIMING.votes);
  assert.equal(host.view()?.bluff?.stage, "identity");
  assert.equal(state.deathmatch?.players.blue?.assets, 5000);
  tick(BLUFF_TIMING.identity);
  const id = state.round.id;
  const plan = state.settlement;
  assert.equal(plan?.directPayouts?.[0]?.amount, 7200);
  room.expireSettlement(id);
  room.expireSettlement(id);
  assert.equal(state.deathmatch?.players.blue?.assets, 12100);
  assert.equal(chipValue(state.ledger.wallets.blue.held), 12100);
  assert.equal(state.deathmatch?.players.red?.assets, 4900);
  assert.equal(state.deathmatch?.players.blue?.totalBet, 100);
  tick(STANDINGS_MS);
  assert.equal(state.deathmatch?.roundNumber, 2);
  assert.equal(state.round.phase, "bluffRole");
  assert.equal(state.bluff?.history.length, 1);
});

test("60秒で終了せず、ホストの操作だけが未確定票を補完する", () => {
  const { state, host, tick, connect, winningSpin } = setup();
  const blue = connect();
  connect();
  host.send({ type: "startGame" });
  tick(BLUFF_TIMING.role + 15000);
  winningSpin();
  blue.send({ type: "selectBluffVote", choice: "red" });
  tick(BLUFF_TIMING.hostClose + 1);
  assert.equal(state.round.phase, "bluffVoting");
  blue.send({ type: "closeBluffVote" });
  assert.deepEqual(blue.last(), { type: "error", code: "rejected" });
  host.send({ type: "closeBluffVote" });
  assert.deepEqual(state.bluff?.votes, {
    red: { choice: null, confirmed: true },
    blue: { choice: "red", confirmed: true },
    green: { choice: null, confirmed: true },
  });
  assert.equal(host.view()?.bluff?.stage, "votes");
});

test("配当は元金込みで分配し、端数と正解者ゼロを処理する", () => {
  const evidence = collectEvidence(
    roster,
    [
      { id: "a", batchId: "a", owner: "red", betId: "straight:1", amount: 10 },
      {
        id: "b",
        batchId: "b",
        owner: "red",
        betId: "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36",
        amount: 1,
      },
    ],
    1,
    "european",
    {},
  );
  assert.equal(evidence[0].payout, 362);
  const examples = [
    {
      liar: "red",
      picks: ["blue", "red", "red"],
      received: [
        ["blue", 181],
        ["green", 181],
      ],
    },
    { liar: null, picks: ["blue", "red", "red"], received: [] },
    {
      liar: null,
      picks: ["blue", null, null],
      received: [
        ["blue", 181],
        ["green", 181],
      ],
    },
    { liar: "red", picks: ["green", null, null], received: [["red", 362]] },
  ] as const;
  for (const sample of examples) {
    const round: BluffRound = {
      since: 0,
      liar: sample.liar,
      edits: {},
      evidence,
      history: [],
      votes: Object.fromEntries(
        roster.map((owner, index) => [owner, { choice: sample.picks[index], confirmed: true }]),
      ),
    };
    const result = distributeBluff(round, { winning: [], losing: [] });
    assert.deepEqual(
      result.directPayouts?.map(({ owner, amount }) => [owner, amount]),
      sample.received,
    );
    assert.ok(
      result.directPayouts?.every(
        ({ amount, values }) => amount === values.reduce((sum, value) => sum + value, 0),
      ),
    );
  }
  const odd = { ...evidence[0], payout: 361 };
  const split: BluffRound = {
    since: 0,
    liar: "red",
    edits: {},
    evidence: [odd, ...evidence.slice(1)],
    history: [],
    votes: { blue: { choice: "red", confirmed: true }, green: { choice: "red", confirmed: true } },
  };
  assert.deepEqual(
    distributeBluff(split, { losing: [], winning: [] }).directPayouts?.map(({ amount }) => amount),
    [180, 180],
  );
});

test("NPCの投票を自動確定し、生存者2人以下で終了、ホストだけ再戦できる", () => {
  const { state, room, host, tick, connect, winningSpin } = setup(() => 0.9);
  const blue = connect();
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  const match = state.deathmatch!;
  state.deathmatch = {
    ...match,
    players: { ...match.players, blue: { ...match.players.blue!, assets: 100 } },
  };
  state.ledger = createPlayerRound((owner) =>
    owner === "blue" ? { 1: 0, 10: 0, 100: 1, 1000: 0 } : state.ledger.wallets[owner].held,
  );
  tick(BLUFF_TIMING.role);
  host.send({ type: "place", betId: "straight:1", values: [100] });
  blue.send({ type: "place", betId: "straight:2", values: [100] });
  host.send({ type: "confirmBet" });
  blue.send({ type: "confirmBet" });
  tick(15000);
  winningSpin();
  assert.equal(state.bluff?.votes.green?.confirmed, true);
  tick(BLUFF_TIMING.hostClose);
  host.send({ type: "closeBluffVote" });
  tick(BLUFF_TIMING.votes + BLUFF_TIMING.identity);
  room.expireSettlement(state.round.id);
  tick(ELIMINATION_MS + STANDINGS_MS);
  assert.equal(state.round.phase, "finished");
  const id = state.round.id;
  blue.send({ type: "rematch" });
  assert.deepEqual(blue.last(), { type: "error", code: "rejected" });
  host.send({ type: "rematch" });
  tick(0);
  assert.notEqual(state.round.id, id);
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.deathmatch?.players.blue?.assets, 5000);
  assert.deepEqual(state.bluff?.history, []);
  blue.request({ type: "leave", roundId: id });
  assert.deepEqual(blue.last(), { type: "error", code: "rejected" });
});

test("規定数精算で終了し、同資産・同累計なら引き分ける", () => {
  const started = SERVER_GAME_MODES.bluff.start(settings, roster, 0);
  assert.equal(started.kind, "match");
  const rules = SERVER_GAME_MODES.bluff;
  assert.equal(rules.settle(settings, started.match, started.ledger, 1, 0).result, null);
  const final = rules.settle(
    settings,
    { ...started.match, roundNumber: settings.values.rounds },
    started.ledger,
    10,
    0,
  );
  assert.deepEqual(final.result, { kind: "draw", winners: [...roster] });
  assert.ok(FINAL_ROUND_MS > 0);
});

test("事前演算の保存情報から3方式で同一の軌跡と出目を再生する", async () => {
  for (const variant of ["european", "american", "jewelry"] as const) {
    const first = await simulateBluffSpin(variant, 104729);
    assert.ok(first && pocketOrder(variant).includes(first.pocket));
    const second = await simulateBluffSpin(variant, first.seed);
    assert.deepEqual(second, first);
    assert.equal(first.frames.at(-1)?.result, first.pocket);
    assert.equal(
      first.frames.slice(0, -1).every(({ result }) => result === null),
      true,
    );
  }
});
