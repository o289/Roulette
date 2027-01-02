import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { BLUFF, BLUFF_TIMING } from "../../shared/games/roulette/modes/bluff.ts";
import {
  getGameMode,
  selectGameMode,
  readGameSettings,
} from "../../shared/games/roulette/settings.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { ELIMINATION_MS, FINAL_ROUND_MS, STANDINGS_MS } from "../../shared/round-timing.ts";
import { SERVER_GAME_MODES } from "../../server/core/games/roulette/modes/registry.ts";
import {
  collectEvidence,
  distributeBluff,
  pickLiar,
  type BluffRound,
} from "../../server/core/games/roulette/modes/bluff/round.ts";
import { simulateBluffSpin } from "../../server/core/games/roulette/modes/bluff/spin.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { applyBetCommand } from "../../server/core/games/roulette/bets.ts";
import {
  createPlayerRound,
  updatePlayerRound,
} from "../../shared/games/common/state/player-chip-wallet.ts";
import { chipValue } from "../../shared/games/common/state/chip-exchange.ts";
import { fundStake } from "../../server/core/games/roulette/modes/deathmatch/rules.ts";
import { pocketOrder } from "../../shared/games/common/roulette.ts";
import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import type { BluffVote } from "../../shared/games/roulette/modes/bluff.ts";
import { inferBluffVote } from "../../server/core/games/roulette/modes/bluff/npc-strategy.ts";

const settings = selectGameMode(undefined, BLUFF);
const roster = ["red", "blue", "green"] as const;
const amounts = (rows: readonly { owner: ChipOwner; amount: number }[] = []) =>
  Object.fromEntries(rows.map(({ owner, amount }) => [owner, amount]));

function setup(random = () => 0) {
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  let now = 1000;
  const pending = new Map<() => void, number>();
  const room = createRoom(state, undefined, {
    now: () => now,
    random,
    npcRandom: () => 0.2,
  });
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
    assert.deepEqual(readGameSettings({ ...settings, variant }), {
      ...settings,
      variant,
    });
  }
  assert.equal(
    readGameSettings({
      ...settings,
      values: { ...settings.values, liarFrequency: 2 },
    }),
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
  const identity = host.view()?.bluff;
  assert.deepEqual(identity?.stage === "identity" && identity.results, [
    {
      owner: "red",
      stake: 100,
      payout: 3600,
      adjustment: -3550,
      transfer: 50,
      net: -50,
    },
    {
      owner: "blue",
      stake: 100,
      payout: 3600,
      adjustment: 50,
      transfer: 3650,
      net: 3550,
    },
    {
      owner: "green",
      stake: 100,
      payout: 0,
      adjustment: -50,
      transfer: -50,
      net: -150,
    },
  ]);
  assert.equal(state.deathmatch?.players.blue?.assets, 5000);
  tick(BLUFF_TIMING.identity);
  const id = state.round.id;
  const plan = state.settlement;
  assert.deepEqual(amounts(plan?.directPayouts), { red: 50, blue: 3650 });
  assert.deepEqual(amounts(plan?.directCharges), { green: 50 });
  room.expireSettlement(id);
  room.expireSettlement(id);
  assert.equal(state.deathmatch?.players.blue?.assets, 8550);
  assert.equal(chipValue(state.ledger.wallets.blue.held), 8550);
  assert.equal(state.deathmatch?.players.red?.assets, 4950);
  assert.equal(state.deathmatch?.players.green?.assets, 4850);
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

test("当選した場所へのBETは、配当に元金を含めて記録する", () => {
  const evidence = collectEvidence(
    roster,
    [
      { id: "a", batchId: "a", owner: "red", betId: "straight:1", amount: 10 },
      {
        id: "b",
        batchId: "b",
        owner: "red",
        betId: "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36",
        amount: 5,
      },
    ],
    1,
    "european",
    {},
  );
  assert.equal(evidence[0].payout, 370);
});

/** red をうそつき役にした1ラウンドを精算する。`seats` は [賭け金, 配当, 投票先]。 */
function payout(
  liar: "red" | null,
  seats: Partial<Record<ChipOwner, readonly [number, number, BluffVote]>>,
  available: Partial<Record<ChipOwner, number>> = {},
) {
  const entries = Object.entries(seats) as [ChipOwner, readonly [number, number, BluffVote]][];
  const round: BluffRound = {
    since: 0,
    liar,
    edits: {},
    history: [],
    evidence: entries.map(([owner, [stake, gross]]) => ({
      owner,
      bets: [],
      stake,
      payout: gross,
      edits: 0,
    })),
    votes: Object.fromEntries(
      entries.map(([owner, [, , choice]]) => [owner, { choice, confirmed: true }]),
    ),
  };
  const funds = Object.fromEntries(entries.map(([owner]) => [owner, available[owner] ?? 10_000]));
  const plan = distributeBluff(round, { winning: [], losing: [] }, funds);
  for (const { amount, values } of [...(plan.directPayouts ?? []), ...(plan.directCharges ?? [])])
    assert.equal(
      values.reduce((sum, value) => sum + value, 0),
      amount,
    );
  return {
    paid: amounts(plan.directPayouts),
    charged: amounts(plan.directCharges),
  };
}

test("BETが当たり見破りに成功すると、配当に賭け金の半分が上乗せされる", () => {
  const result = payout("red", {
    red: [1000, 0, null],
    blue: [1000, 2000, "red"],
  });
  assert.deepEqual(result, { paid: { blue: 2500 }, charged: {} });
});

test("BETが当たり見破りに失敗すると、配当の半分がうそつきに渡る", () => {
  const result = payout("red", {
    red: [1000, 0, null],
    blue: [1000, 2000, null],
  });
  assert.deepEqual(result, { paid: { red: 1000, blue: 1000 }, charged: {} });
});

test("BETが外れ見破りに成功すると、賭け金の半分が戻る", () => {
  const result = payout("red", {
    red: [1000, 0, null],
    blue: [1000, 0, "red"],
  });
  assert.deepEqual(result, { paid: { blue: 500 }, charged: {} });
});

test("BETが外れ見破りに失敗すると、賭け金の半分を追加で払い、うそつきが受け取る", () => {
  const result = payout("red", { red: [1000, 0, null], blue: [1000, 0, null] });
  assert.deepEqual(result, { paid: { red: 500 }, charged: { blue: 500 } });
});

test("配当が賭け金より少ないBETで見破りに失敗すると、賭け金の半分を失う", () => {
  // 1,000のうち10だけが当たり、20戻る。失うのは500で、配当で足りない480を資産から払う。
  const result = payout("red", {
    red: [1000, 0, null],
    blue: [1000, 20, null],
  });
  assert.deepEqual(result, { paid: { red: 500 }, charged: { blue: 480 } });
});

test("うそつきが1人にでも見破られると、当たり配当はなく、失敗した人の分だけを受け取る", () => {
  const result = payout("red", {
    red: [1000, 2000, null],
    blue: [1000, 0, "red"],
    green: [1000, 0, null],
  });
  assert.deepEqual(result, {
    paid: { red: 500, blue: 500 },
    charged: { green: 500 },
  });
});

test("うそつきが誰にも見破られないと、当たり配当と失敗した人の分を受け取る", () => {
  const result = payout("red", {
    red: [1000, 2000, null],
    blue: [1000, 2000, null],
    green: [1000, 0, "blue"],
  });
  assert.deepEqual(result, {
    paid: { red: 3500, blue: 1000 },
    charged: { green: 500 },
  });
});

test("うそつきがいない回は、失敗した人の分を成功した人で等分する", () => {
  const result = payout(null, {
    red: [1000, 0, null],
    blue: [1000, 0, null],
    green: [1000, 0, "red"],
  });
  // 成功した2人は、賭け金の半分の500と、失敗した1人の500の半分を受け取る。
  assert.deepEqual(result, {
    paid: { red: 750, blue: 750 },
    charged: { green: 500 },
  });
});

test("うそつきがいない回に全員が失敗すると、失った分はディーラーが回収する", () => {
  const result = payout(null, {
    red: [1000, 2000, "blue"],
    blue: [1000, 0, "red"],
  });
  assert.deepEqual(result, { paid: { red: 1000 }, charged: { blue: 500 } });
});

test("追加の支払いは残っている資産までで、うそつきは実際に払われた分だけを受け取る", () => {
  const seats = { red: [1000, 0, null], blue: [1000, 0, null] } as const;
  assert.deepEqual(payout("red", seats, { blue: 200 }), {
    paid: { red: 200 },
    charged: { blue: 200 },
  });
  assert.deepEqual(payout("red", seats, { blue: 0 }), {
    paid: {},
    charged: {},
  });
});

test("賭け金の半分に端数が出ると、2.5単位に切り捨てる", () => {
  const result = payout("red", {
    red: [102.5, 0, null],
    blue: [102.5, 0, "red"],
    green: [102.5, 0, null],
  });
  assert.deepEqual(result, {
    paid: { red: 50, blue: 50 },
    charged: { green: 50 },
  });
});

test("追加の支払いは、大きいチップを両替して資産から引く", () => {
  const round = createPlayerRound(() => ({ 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 1 }));
  const settled = updatePlayerRound(round, {
    type: "settle",
    bets: round.bets,
    winning: [],
    directCharges: [{ owner: "blue", amount: 50, values: [10, 10, 10, 10, 10] }],
  });
  assert.equal(chipValue(settled.wallets.blue.held), 950);
  assert.equal(chipValue(settled.wallets.red.held), 1000);
});

test("NPCは、他より極端に少ない額を外した人を、うそつきと疑う", () => {
  const row = (owner: ChipOwner, stake: number) => ({
    owner,
    stake,
    payout: 0,
    edits: 0,
    bets: [{ id: "straight:2", label: "2", stake, payout: 0, chance: 1 / 37 }],
  });
  const evidence = [row("red", 2000), row("blue", 100), row("green", 2000)];
  assert.equal(
    inferBluffVote("red", "balanced", evidence, [], false, () => 0.5),
    "blue",
  );
  const even = [row("red", 2000), row("blue", 2000), row("green", 2000)];
  assert.equal(
    inferBluffVote("red", "balanced", even, [], false, () => 0.5),
    null,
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
    players: {
      ...match.players,
      blue: { ...match.players.blue!, assets: 100 },
    },
  };
  state.ledger = createPlayerRound((owner) =>
    owner === "blue"
      ? { 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 1, 500: 0, 1000: 0 }
      : state.ledger.wallets[owner].held,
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

test("NPCが最初にBETを置いただけでは、置き直し回数は0", () => {
  const { state, host, tick } = setup(() => 0.9);
  host.send({ type: "addNpc" });
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  tick(BLUFF_TIMING.role);
  tick(15000);
  for (const owner of ["blue", "green"] as const) {
    assert.ok(state.ledger.bets.some((chip) => chip.owner === owner));
    assert.equal(state.bluff?.edits[owner] ?? 0, 0);
  }
});

test("NPCが置いてあるBETを置き直すと、置き直し回数は1", () => {
  const { state, host, tick } = setup(() => 0.9);
  host.send({ type: "addNpc" });
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  tick(BLUFF_TIMING.role);
  // NPCが置く前に、そのNPCのBETを1つ用意しておく。
  const funded = fundStake(state.ledger, "blue", 100)!;
  state.ledger = applyBetCommand(funded.ledger, "blue", {
    type: "place",
    betId: "straight:1",
    values: funded.values,
  });
  tick(15000);
  assert.equal(state.bluff?.edits.blue, 1);
});
