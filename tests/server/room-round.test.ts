import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import type { RoomRequest } from "../../shared/protocol.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";
import type { RoomState } from "../../server/core/room/room-state.ts";
import {
  rouletteRoom,
  waitingRouletteState,
  type RouletteTestRoom,
} from "./helpers/roulette-room.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { selectGameMode, type GameSettings } from "../../shared/games/roulette/settings.ts";
import { DOUBLE_ZERO, JEWEL_POCKETS } from "../../shared/games/common/roulette.ts";
import { ALL_JEWELS_BET_ID } from "../../shared/games/common/roulette-rules.ts";
import { planSettlement } from "../../shared/games/common/state/roulette-settlement.ts";

const MOVING_WHEEL: WheelPhysicsState = {
  elapsed: 0.5,
  spinning: true,
  finished: false,
  result: null,
  ball: { x: 0.26, y: 0.05, z: 0 },
  ballRotation: { x: 0, y: 0, z: 0, w: 1 },
  ballSpeed: 0.5,
  rotorAngle: 0.2,
  rotorSpeed: 0.3,
  localRadius: 0.26,
  relativeSpeed: 0.4,
};

function join(game: RouletteTestRoom, token?: string, startRound?: (id: number) => void) {
  const { messages, request: send, disconnect } = game.connect(token, startRound);
  const latest = () => {
    const message = messages.at(-1);
    assert.ok(message);
    return message;
  };
  const snapshot = () => {
    const message = latest();
    assert.ok(message.type === "state" || message.type === "joined");
    return message.state;
  };
  const rejected = () => {
    const message = latest();
    assert.equal(message.type, "error");
    assert.equal(message.code, "rejected");
  };
  const joined = latest();
  assert.equal(joined.type, "joined");
  return {
    send,
    disconnect,
    token: joined.token,
    latest,
    snapshot,
    rejected,
  };
}

test("サーバーが共通精算計画を送り、再生完了を待って残高を一度だけ更新する", () => {
  const game = rouletteRoom();
  const { room } = game;
  const starts: number[] = [];
  const startRound = (id: number) => starts.push(id);
  const a = join(game, undefined, startRound);
  const b = join(game, undefined, startRound);
  const openingA = a.snapshot().held;
  const openingB = b.snapshot().held;
  const place = {
    type: "place",
    roundId: 1,
    betId: "straight:0",
    values: [10],
  } as const satisfies RoomRequest;
  a.send(place);
  b.send({ ...place, betId: "straight:11" });

  assert.equal(room.advance("result"), null);
  a.send({ type: "start", roundId: 1 });
  const accepted = a.latest();
  assert.equal(accepted.type, "state");
  assert.equal(accepted.accepted, "start");
  assert.equal(b.snapshot().round.phase, "closed");
  assert.equal(b.snapshot().bets.length, 2);
  b.send({ type: "start", roundId: 1 });
  b.rejected();
  assert.deepEqual(starts, [1]);
  a.send({ type: "undo", roundId: 1 });
  a.rejected();
  b.send(place);
  b.rejected();

  assert.deepEqual(room.advance("spin"), { id: 1, phase: "spinning" });
  assert.equal(room.advance("result"), null);
  const moving = MOVING_WHEEL;
  room.publishWheel(0, moving);
  assert.equal(a.latest().type, "state");
  room.publishWheel(1, moving);
  assert.deepEqual(a.latest(), b.latest());
  assert.equal(a.latest().type, "wheel");
  const midSpin = join(game);
  assert.deepEqual(midSpin.snapshot().wheel, moving);
  midSpin.disconnect();
  a.disconnect();
  const settled = { ...moving, elapsed: 1, spinning: false, finished: true, result: 0 };
  room.publishWheel(1, settled);
  assert.deepEqual(room.advance("result"), { id: 1, phase: "result", number: 0 });
  assert.equal(room.advance("result"), null);
  const resumed = join(game, a.token);
  assert.deepEqual(resumed.snapshot().round, b.snapshot().round);
  assert.deepEqual(resumed.snapshot().wheel, settled);
  assert.equal(resumed.snapshot().bets.length, 2);
  assert.equal(resumed.snapshot().held[10], openingA[10] - 1);
  assert.equal(room.beginSettlement(), true);
  const plan = resumed.snapshot().settlement;
  assert.ok(plan);
  assert.deepEqual(b.snapshot().settlement, plan);
  assert.equal(plan.winning[0].bet.id, "straight:0");
  assert.equal(plan.winning[0].players[0].amount, 350);
  assert.equal(plan.losing[0].bet.id, "straight:11");
  resumed.send({ type: "settlementDone", roundId: 1 });
  resumed.send({ type: "settlementDone", roundId: 1 });
  b.send({ type: "settlementDone", roundId: 2 });
  assert.equal(b.snapshot().round.phase, "settling");
  b.send({ type: "settlementDone", roundId: 1 });
  assert.deepEqual(resumed.snapshot().round, { id: 2, phase: "open" });
  assert.deepEqual(resumed.snapshot().bets, []);
  assert.equal(resumed.snapshot().settlement, null);
  assert.deepEqual(resumed.snapshot().held, {
    ...openingA,
    25: openingA[25] + 2,
    100: openingA[100] + 3,
  });
  assert.deepEqual(b.snapshot().held, { ...openingB, 10: openingB[10] - 1 });

  room.expireSettlement(1);
  resumed.send(place);
  resumed.rejected();
  resumed.send({ ...place, roundId: 2 });
  assert.equal(b.snapshot().bets.length, 1);
});

test("タイムアウトした回転をBET受付へ戻さず再試行できる", () => {
  const game = rouletteRoom();
  const { room } = game;
  const player = join(game, undefined, () => {});
  player.send({ type: "start", roundId: 1 });
  room.advance("spin");
  room.failSpin(1);
  assert.equal(player.snapshot().round.phase, "retry");
  assert.equal(room.advance("result"), null);
  player.send({ type: "start", roundId: 1 });
  assert.equal(room.advance("spin")?.phase, "spinning");
});

test("再生完了通知がなくても精算タイムアウト後に進行する", () => {
  const game = rouletteRoom();
  const { room } = game;
  const player = join(game, undefined, () => {});
  player.send({ type: "place", roundId: 1, betId: "straight:0", values: [10] });
  player.send({ type: "start", roundId: 1 });
  room.advance("spin");
  room.publishWheel(1, { ...MOVING_WHEEL, spinning: false, finished: true, result: 0 });
  room.advance("result");
  assert.equal(room.beginSettlement(), true);
  room.expireSettlement(2);
  assert.equal(player.snapshot().round.phase, "settling");
  room.expireSettlement(1);
  assert.deepEqual(player.snapshot().round, { id: 2, phase: "open" });
  assert.equal(player.snapshot().held[100], 43);
});

test("保存した部屋から残高・BET・席トークンを復元する", () => {
  let saved: RoomState | undefined;
  const original = rouletteRoom({
    save: (state) => {
      saved = structuredClone(state);
    },
  });
  const player = join(original);
  player.send({ type: "place", roundId: 1, betId: "straight:11", values: [10] });
  assert.ok(saved);

  const restored = rouletteRoom({ state: saved });
  const resumed = join(restored, player.token);
  assert.equal(resumed.token, player.token);
  assert.deepEqual(resumed.snapshot(), player.snapshot());
});

test("BETのないラウンドはテーブルの結果通知を待ち、所持コインを維持する", () => {
  const game = rouletteRoom();
  const { room } = game;
  const player = join(game, undefined, () => {});
  const opening = player.snapshot().held;
  player.send({ type: "start", roundId: 1 });
  room.advance("spin");
  room.publishWheel(1, { ...MOVING_WHEEL, spinning: false, finished: true, result: 0 });
  room.advance("result");
  assert.equal(room.beginSettlement(), true);
  assert.deepEqual(player.snapshot().round, { id: 1, phase: "settling", number: 0 });
  assert.deepEqual(player.snapshot().settlement, { winning: [], losing: [] });
  player.send({ type: "settlementDone", roundId: 1 });
  assert.deepEqual(player.snapshot().round, { id: 2, phase: "open" });
  assert.deepEqual(player.snapshot().held, opening);
});

test("アメリカン方式で00を同期し、ヨーロピアン専用BETを拒否して共通結果を精算する", () => {
  const hostToken = crypto.randomUUID();
  const game = rouletteRoom({
    state: waitingRouletteState(hostToken),
    driver: { after: () => () => {}, playRound: () => {} },
  });
  const { room } = game;
  const host = join(game, hostToken);
  const guest = join(game);
  const practice = selectGameMode(undefined, PRACTICE);
  guest.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    roundId: 1,
    settings: { ...practice, variant: "american" },
  });
  guest.rejected();
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    roundId: 1,
    settings: { ...practice, variant: "american" },
  });
  assert.equal((guest.snapshot().floor?.settings as GameSettings | undefined)?.variant, "american");
  host.send({ type: "startGame", roundId: 1 });
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    roundId: 2,
    settings: practice,
  });
  host.rejected();
  assert.equal(room.rouletteVariant(), "american");

  const place = { type: "place", roundId: 2, values: [10] } as const;
  host.send({ ...place, betId: "zeroFour:0-1-2-3" });
  host.rejected();
  host.send({ ...place, betId: `straight:${DOUBLE_ZERO}` });
  host.send({ ...place, betId: `courtesy:0-${DOUBLE_ZERO}` });
  guest.send({ ...place, betId: "straight:0" });
  host.send({ type: "confirmBet", roundId: 2 });
  guest.send({ type: "confirmBet", roundId: 2 });
  room.advance("spin");
  room.publishWheel(2, { ...MOVING_WHEEL, spinning: false, finished: true, result: DOUBLE_ZERO });
  assert.deepEqual(room.advance("result"), { id: 2, phase: "result", number: DOUBLE_ZERO });
  assert.equal(room.beginSettlement(), true);
  const plan = host.snapshot().settlement;
  assert.ok(plan);
  assert.deepEqual(guest.snapshot().settlement, plan);
  assert.deepEqual(
    plan.winning.map(({ total }) => total),
    [170, 350],
  );
  assert.deepEqual(
    plan.losing.map(({ bet }) => bet.id),
    ["straight:0"],
  );
});

test("コーテシーは両方のゼロに分割倍率を払い、1・2・3では負けとなる", () => {
  const betId = `courtesy:0-${DOUBLE_ZERO}`;
  const chips = [{ id: "courtesy", owner: "red", betId, amount: 100 }] as const;
  for (const pocket of [0, DOUBLE_ZERO]) {
    const { winning, losing } = planSettlement(chips, pocket, "american");
    assert.equal(losing.length, 0);
    assert.equal(winning[0]?.players[0]?.amount, 1700);
  }
  for (const pocket of [1, 2, 3, 36]) {
    const { winning, losing } = planSettlement(chips, pocket, "american");
    assert.equal(winning.length, 0);
    assert.equal(losing[0]?.bet.id, betId);
  }
  const player = join(rouletteRoom());
  player.send({ type: "place", roundId: 1, betId, values: [100] });
  player.rejected();
});

test("サーバーは同じ宝石区分への追加を受け付け、すべて取り消した後にのみ切替を許可する", () => {
  const hostToken = crypto.randomUUID();
  const game = rouletteRoom({
    state: waitingRouletteState(hostToken),
    driver: { after: () => () => {}, playRound: () => {} },
  });
  const host = join(game, hostToken);
  join(game);
  const settings = { ...selectGameMode(undefined, PRACTICE), variant: "jewelry" as const };
  host.send({ type: "updateSelectedGameSettings", gameId: "roulette", roundId: 1, settings });
  host.send({ type: "startGame", roundId: 1 });
  const ruby = `straight:${JEWEL_POCKETS[0].id}`;
  const bet = { type: "place", roundId: 2, values: [10] } as const;
  host.send({ ...bet, betId: ruby });
  host.send({ ...bet, betId: ruby });
  assert.equal(host.snapshot().bets.filter(({ owner }) => owner === "red").length, 2);
  host.send({ ...bet, betId: `straight:${JEWEL_POCKETS[1].id}` });
  host.rejected();
  host.send({ ...bet, betId: "straight:12" });
  host.rejected();
  host.send({ ...bet, betId: ALL_JEWELS_BET_ID });
  host.rejected();
  host.send({ type: "undo", roundId: 2 });
  host.send({ ...bet, betId: ALL_JEWELS_BET_ID });
  host.rejected();
  host.send({ type: "undo", roundId: 2 });
  host.send({ ...bet, betId: ALL_JEWELS_BET_ID });
  assert.equal(
    host
      .snapshot()
      .bets.filter(({ owner }) => owner === "red")
      .every(({ betId }) => betId === ALL_JEWELS_BET_ID),
    true,
  );
});
