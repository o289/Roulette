// Issue #231: ROULETTE の2.5を含むBET、自動BET、練習モード、BLUFF の切り捨てと徴収。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { closeBetting } from "../../server/core/games/roulette/modes/deathmatch/rules.ts";
import { applyBetCommand } from "../../server/core/games/roulette/bets.ts";
import { SERVER_GAME_MODES } from "../../server/core/games/roulette/modes/registry.ts";
import {
  distributeBluff,
  type BluffRound,
} from "../../server/core/games/roulette/modes/bluff/round.ts";
import {
  createPlayerRound,
  updatePlayerRound,
} from "../../shared/games/common/state/player-chip-wallet.ts";
import { BLUFF, BLUFF_TIMING } from "../../shared/games/roulette/modes/bluff.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { JEWEL_RACE } from "../../shared/games/roulette/modes/jewel-race.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { TARGET_RACE } from "../../shared/games/roulette/modes/target-race.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { requiredStake } from "../../shared/games/roulette/public-room-state.ts";
import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import type { BluffVote } from "../../shared/games/roulette/modes/bluff.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";

const VALUES = [2.5, 5, 10, 25, 100, 500, 1000] as const;
type Counts = Partial<Record<(typeof VALUES)[number], number>>;
const counts = (value: Counts = {}) =>
  ({ 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 0, ...value }) as never;
const total = (held: object) =>
  Object.entries(held).reduce((sum, [value, count]) => sum + Number(value) * Number(count), 0);
const stakeOf = (bets: readonly { owner: string; amount: number }[], owner: ChipOwner) =>
  bets.filter((bet) => bet.owner === owner).reduce((sum, bet) => sum + bet.amount, 0);

/** 共通の部屋を、手動の時計で動かす。 */
function setup() {
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  let now = 1000;
  const pending = new Map<() => void, number>();
  const room = createRoom(state, undefined, {
    now: () => now,
    random: () => 0,
    npcRandom: () => 0.2,
  });
  room.bindRoundDriver({
    after(delay, callback) {
      pending.set(callback, now + delay);
      return () => void pending.delete(callback);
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
  function connect(joinToken?: string) {
    const log: RoomMessage[] = [];
    const connection = room.connect((message) => log.push(message));
    const request = (message: RoomRequest) => connection.receive(JSON.stringify(message));
    request({ type: "join", token: joinToken });
    return {
      send: (command: RoomCommand) => request({ ...command, roundId: state.round.id }),
      last: () => log.at(-1),
    };
  }
  /** 当たり目を指定して回し、配当の段階にする。 */
  function showResult(pocket: number) {
    const id = state.round.id;
    assert.equal(room.advance("spin")?.phase, "spinning");
    room.publishWheel(id, {
      elapsed: 20,
      spinning: false,
      finished: true,
      result: pocket,
      ball: { x: 0.26, y: 0.05, z: 0 },
      ballRotation: { x: 0, y: 0, z: 0, w: 1 },
      ballSpeed: 0,
      rotorAngle: 0.2,
      rotorSpeed: 0,
      localRadius: 0.26,
      relativeSpeed: 0,
    });
    assert.equal(room.advance("result")?.phase, "result");
    room.beginSettlement();
  }
  return { state, room, tick, connect, showResult, host: connect(token) };
}

test("ROULETTE で2.5を含むBETが、配当まで正しい金額になる", () => {
  const { state, room, host, connect, showResult } = setup();
  const guest = connect();
  host.send({
    type: "updateSettings",
    settings: selectGameMode(undefined, DEATHMATCH),
  });
  host.send({ type: "startGame" });
  state.ledger = createPlayerRound((owner) =>
    owner === "red" ? counts({ 2.5: 1, 100: 10 }) : counts({ 1000: 5 }),
  );
  host.send({ type: "place", betId: "straight:1", values: [100, 2.5, 2.5] as never });
  assert.equal(state.ledger.bets.length, 0, "2.5は1枚しか持っていない");
  host.send({ type: "place", betId: "straight:1", values: [100, 2.5] as never });
  host.send({ type: "place", betId: "straight:1", values: [100, 100] });
  assert.equal(stakeOf(state.ledger.bets, "red"), 302.5);
  assert.equal(total(state.ledger.wallets.red.held), 700);
  guest.send({ type: "place", betId: "straight:2", values: [1000] });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  showResult(1);
  room.expireSettlement(state.round.id);
  // 302.5 の36倍(賭け金を含む)と、残りの700。
  assert.equal(total(state.ledger.wallets.red.held), 700 + 302.5 * 36);
  assert.equal(state.deathmatch?.players.red?.assets, 11_590);
});

const MODES = [
  ["DEATH MATCH", DEATHMATCH],
  ["SIMPLE", SIMPLE],
  ["JEWEL RACE", JEWEL_RACE],
  ["TARGET RACE", TARGET_RACE],
  ["BLUFF", BLUFF],
] as const;

for (const [name, mode] of MODES) {
  test(`ROULETTE の全モードの自動BETは、25のコインだけ持っていても最低BET額を置ける(${name})`, () => {
    const settings = selectGameMode(undefined, mode);
    // 先に置いた額があると、不足分が25の倍数にならない(25を10や5へ崩す)。
    for (const placed of [[], [10], [5], [100, 5]]) {
      const started = SERVER_GAME_MODES[settings.mode].start(settings, ["red", "blue"], 0);
      assert.equal(started.kind, "match");
      if (started.kind !== "match") return;
      let ledger = createPlayerRound(() => counts({ 25: 100 }));
      if (placed.length) {
        const wallets = createPlayerRound(() => counts({ 25: 100, 5: 1, 10: 1, 100: 1 }));
        const next = applyBetCommand(wallets, "red", {
          type: "place",
          betId: "straight:1",
          values: placed as never,
        });
        assert.notEqual(next, wallets);
        ledger = {
          bets: next.bets,
          wallets: { ...ledger.wallets, red: ledger.wallets.red },
        };
      }
      const match = {
        ...started.match,
        players: {
          ...started.match.players,
          red: { ...started.match.players.red!, stake: stakeOf(ledger.bets, "red") },
        },
      };
      const before = total(ledger.wallets.red.held) + stakeOf(ledger.bets, "red");
      const closed = closeBetting(match, ledger, () => 0);
      assert.ok(closed, `先に置いた額 ${placed.join("+")}`);
      assert.equal(stakeOf(closed.ledger.bets, "red"), requiredStake(match, "red"));
      assert.equal(
        total(closed.ledger.wallets.red.held) + stakeOf(closed.ledger.bets, "red"),
        before,
      );
      assert.equal(closed.ledger.wallets.red.held[2.5 as never], 0, "手持ちに2.5がない");
      assert.ok(
        closed.ledger.bets.every(({ amount }) => (amount as number) !== 2.5),
        "盤に2.5がない",
      );
    }
  });
}

test("BLUFF で2.5だけ賭けて時間切れになっても、不足分が自動で置かれて締め切られる", () => {
  const { state, host, connect, tick } = setup();
  const blue = connect();
  connect();
  const settings = selectGameMode(undefined, BLUFF);
  host.send({
    type: "updateSettings",
    settings: { ...settings, values: { ...settings.values, minimumBet: 100 } },
  });
  host.send({ type: "startGame" });
  tick(BLUFF_TIMING.role);
  assert.equal(state.round.phase, "open");
  const held = state.ledger.wallets;
  state.ledger = createPlayerRound((owner) =>
    owner === "blue" ? counts({ 2.5: 1, 100: 50 }) : held[owner].held,
  );
  blue.send({ type: "place", betId: "straight:2", values: [2.5] as never });
  assert.equal(stakeOf(state.ledger.bets, "blue"), 2.5);
  tick(settings.values.betDurationSeconds * 1000);
  assert.equal(state.round.phase, "closed");
  assert.equal(stakeOf(state.ledger.bets, "blue"), 100);
  assert.equal(total(state.ledger.wallets.blue.held), 4_902.5);
});

test("自動BETが端数のために5を崩しても、手持ちと賭け金の合計は変わらない", () => {
  const settings = selectGameMode(undefined, SIMPLE);
  const started = SERVER_GAME_MODES.simple.start(settings, ["red", "blue"], 0);
  assert.equal(started.kind, "match");
  if (started.kind !== "match") return;
  const ledger = applyBetCommand(
    createPlayerRound(() => counts({ 2.5: 1, 5: 60 })),
    "red",
    { type: "place", betId: "straight:1", values: [2.5] as never },
  );
  assert.equal(ledger.bets.length, 1);
  const match = {
    ...started.match,
    players: { ...started.match.players, red: { ...started.match.players.red!, stake: 2.5 } },
  };
  const closed = closeBetting(match, ledger, () => 0);
  assert.ok(closed);
  assert.equal(stakeOf(closed.ledger.bets, "red"), requiredStake(match, "red"));
  assert.equal(total(closed.ledger.wallets.red.held) + stakeOf(closed.ledger.bets, "red"), 302.5);
  // 不足の247.5は、5を49枚と、5を崩した2.5を1枚。残りは5が10枚と2.5が1枚。
  assert.deepEqual(closed.ledger.wallets.red.held, counts({ 2.5: 1, 5: 10 }));
});

test("練習モードでは、2.5を賭けられる", () => {
  const { state, host, connect } = setup();
  connect();
  host.send({ type: "updateSettings", settings: { mode: "practice", values: {} } });
  host.send({ type: "startGame" });
  assert.ok(state.practice);
  host.send({ type: "place", betId: "straight:1", values: [2.5] as never });
  assert.equal(stakeOf(state.ledger.bets, "red"), 2.5);
});

/** red をうそつき役にできる1ラウンドを精算する。`seats` は [賭け金, 配当, 投票先]。 */
function payout(
  liar: "red" | null,
  seats: Partial<Record<ChipOwner, readonly [number, number, BluffVote]>>,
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
  const plan = distributeBluff(
    round,
    { winning: [], losing: [] },
    Object.fromEntries(entries.map(([owner]) => [owner, 10_000])),
  );
  const amounts = (rows: typeof plan.directPayouts = []) =>
    Object.fromEntries(rows.map(({ owner, amount }) => [owner, amount]));
  return { paid: amounts(plan.directPayouts), charged: amounts(plan.directCharges) };
}

test("BLUFF の半分が2.5単位にならない時は、2.5単位に切り捨てる", () => {
  // 102.5 の半分の 51.25 は 50 にする。見破った blue の上乗せも、外した green の支払いも同じ。
  assert.deepEqual(
    payout("red", {
      red: [102.5, 0, null],
      blue: [102.5, 0, "red"],
      green: [102.5, 0, null],
    }),
    { paid: { red: 50, blue: 50 }, charged: { green: 50 } },
  );
  // 2.5の倍数になる半分は、そのまま(105 の半分は 52.5)。
  assert.deepEqual(payout("red", { red: [105, 0, null], blue: [105, 0, "red"] }), {
    paid: { blue: 52.5 },
    charged: {},
  });
});

test("BLUFF の山分けが2.5単位にならない時は、2.5単位に切り捨てる", () => {
  // 失敗した green の50を、成功した3人で分ける。16.66… は 15。各自は賭け金の半分の50も受け取る。
  assert.deepEqual(
    payout(null, {
      red: [100, 0, null],
      blue: [100, 0, null],
      black: [100, 0, null],
      green: [100, 0, "red"],
    }),
    { paid: { red: 65, blue: 65, black: 65 }, charged: { green: 50 } },
  );
});

test("BLUFF の徴収は、25を1枚と10を3枚持つ人から30をおつりなしで取る", () => {
  const round = createPlayerRound(() => counts({ 25: 1, 10: 3 }));
  const settled = updatePlayerRound(round, {
    type: "settle",
    bets: round.bets,
    winning: [],
    directCharges: [{ owner: "blue", amount: 30, values: [25, 5] as never }],
  });
  assert.deepEqual(settled.wallets.blue.held, counts({ 25: 1 }));
});

test("自動BETは、手持ちの合計が足りれば、どの額面の組み合わせでも締め切れる", () => {
  const settings = selectGameMode(undefined, SIMPLE);
  const started = SERVER_GAME_MODES.simple.start(settings, ["red", "blue"], 0);
  assert.equal(started.kind, "match");
  if (started.kind !== "match") return;
  /** 額面ごとの、試す枚数の上限。 */
  const limits = [
    [2.5, 2],
    [5, 2],
    [10, 3],
    [25, 2],
    [100, 2],
    [500, 1],
    [1000, 1],
  ] as const;
  const wallets = limits.reduce<Counts[]>(
    (list, [value, limit]) =>
      list.flatMap((held) =>
        Array.from({ length: limit + 1 }, (_, count) => ({ ...held, [value]: count })),
      ),
    [{}],
  );
  const failures: string[] = [];
  let tried = 0;
  for (const required of [30, 100, 102.5, 250]) {
    const match = {
      ...started.match,
      minimumBet: required,
      players: {
        red: { ...started.match.players.red!, assets: 100_000 },
        blue: { ...started.match.players.blue!, assets: 100_000, stake: required },
      },
    };
    for (const held of wallets) {
      const own = total(counts(held));
      if (own < required) continue;
      tried++;
      const round = createPlayerRound((owner) => counts(owner === "red" ? held : {}));
      // blue は、置き終えている扱いにする。
      const ledger = {
        ...round,
        bets: [
          { id: "b", batchId: "b", owner: "blue", betId: "straight:2", amount: required },
        ] as never,
      };
      const label = `${required}: ${JSON.stringify(held)}`;
      const closed = closeBetting(match, ledger, () => 0);
      if (
        !closed ||
        stakeOf(closed.ledger.bets, "red") !== required ||
        total(closed.ledger.wallets.red.held) !== own - required
      )
        failures.push(label);
    }
  }
  assert.ok(tried > 1_000);
  assert.deepEqual(failures.slice(0, 5), [], `締め切れない組み合わせ ${failures.length}件`);
});

test("最低BET額に届かない端数のある資産は、自動BETで全額を置く", () => {
  const settings = selectGameMode(undefined, SIMPLE);
  const started = SERVER_GAME_MODES.simple.start(settings, ["red", "blue"], 0);
  assert.equal(started.kind, "match");
  if (started.kind !== "match") return;
  for (const held of [{ 2.5: 1, 100: 1 }, { 2.5: 1, 5: 1 }, { 2.5: 1 }] as Counts[]) {
    const assets = total(counts(held));
    const match = {
      ...started.match,
      minimumBet: 250,
      players: {
        red: { ...started.match.players.red!, assets },
        blue: { ...started.match.players.blue!, assets: 300 },
      },
    };
    const ledger = createPlayerRound((owner) => counts(owner === "red" ? held : { 100: 2, 10: 5 }));
    const closed = closeBetting(match, ledger, () => 0);
    assert.ok(closed, `資産 ${assets}`);
    assert.equal(stakeOf(closed.ledger.bets, "red"), assets);
    assert.equal(total(closed.ledger.wallets.red.held), 0);
  }
});
