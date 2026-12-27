import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { applyBetCommand } from "../../server/core/games/roulette/bets.ts";
import { fundStake, startMatch } from "../../server/core/games/roulette/modes/deathmatch/rules.ts";
import {
  chooseNpcPlan,
  projectedAssets,
} from "../../server/core/games/roulette/modes/deathmatch/npc-strategy.ts";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { chipValue } from "../../shared/games/common/state/chip-exchange.ts";
import { JEWEL_POCKETS } from "../../shared/games/common/roulette.ts";
import { ALL_JEWELS_BET_ID, jewelryBetCategory } from "../../shared/games/common/roulette-rules.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";
import type { PlacedBetChip } from "../../shared/games/common/state/board-bets.ts";

function setup(npcRandom = () => 0.33) {
  let time = 100;
  let deletes = 0;
  let cancellations = 0;
  const spinIds: number[] = [];
  const scheduled = new Map<() => void, number>();
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  const room = createRoom(state, undefined, {
    now: () => time,
    npcRandom,
    random: () => 0.01,
    onDelete: () => {
      deletes++;
    },
  });
  room.bindRoundDriver({
    after(delay, run) {
      scheduled.set(run, time + delay);
      return () => scheduled.delete(run);
    },
    playRound: (id) => {
      spinIds.push(id);
    },
    cancelRound: () => {
      cancellations++;
    },
  });
  function connect(joinToken?: string) {
    const events: RoomMessage[] = [];
    const connection = room.connect((event) => events.push(event));
    const request = (payload: RoomRequest) => connection.receive(JSON.stringify(payload));
    const command = (payload: RoomCommand) => request({ ...payload, roundId: state.round.id });
    request({ type: "join", token: joinToken });
    return { events, request, command, last: () => events.at(-1) };
  }
  function elapse(ms: number) {
    const end = time + ms;
    for (;;) {
      const next = [...scheduled].sort(([, a], [, b]) => a - b)[0];
      if (!next || next[1] > end) break;
      const [callback, due] = next;
      time = due;
      scheduled.delete(callback);
      callback();
    }
    time = end;
  }
  return {
    room,
    state,
    connect,
    host: connect(token),
    elapse,
    spinIds,
    scheduled,
    deletes: () => deletes,
    cancellations: () => cancellations,
  };
}

test("ホストとNPCで6席を共有し、NPCに固定せず性格を割り当てる", () => {
  const { host, connect, state } = setup();
  const guest = connect();
  guest.command({ type: "addNpc" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  for (let i = 0; i < 4; i++) host.command({ type: "addNpc" });
  host.command({ type: "configureNpc", owner: "green", preference: "cautious" });
  host.command({ type: "configureNpc", owner: "black", preference: "cautious" });
  host.command({ type: "removeNpc", owner: "purple" });
  host.command({ type: "addNpc" });
  assert.equal(state.npcs?.purple?.number, 4);
  host.command({ type: "addNpc" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.equal(connect().last()?.type, "error");
  host.command({ type: "startGame" });
  assert.equal(Object.keys(state.deathmatch!.players).length, 6);
  assert.equal(Object.keys(state.sessions).length, 2);
  const roster = Object.values(state.npcs!);
  assert.equal(roster.filter(({ personality }) => personality === "cautious").length, 2);
  assert.notEqual(state.npcs!.purple!.personality, state.npcs!.gold!.personality);
  host.command({ type: "removeNpc", owner: "purple" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.equal(
    chipValue(state.ledger.wallets.purple.held),
    DEFAULT_GAME_SETTINGS.values.initialFunds,
  );
});

test("人間が確定すると5人のNPCが速やかに有効なBETを確定する", () => {
  const { host, state, elapse, spinIds, scheduled } = setup();
  host.command({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  host.command({ type: "gameReady", transitionId: 1 });
  host.command({ type: "startSelectedGame", gameId: "roulette" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  for (let i = 0; i < 5; i++) host.command({ type: "addNpc" });
  host.command({ type: "startSelectedGame", gameId: "roulette" });
  assert.equal(state.round.phase, "open");
  assert.equal(scheduled.size, 2);
  const deadline = state.deathmatch!.endsAt;
  host.command({ type: "place", betId: "straight:0", values: [1000] });
  host.command({ type: "confirmBet" });
  elapse(2500);
  assert.equal(state.round.phase, "closed");
  assert.equal(spinIds.length, 1);
  assert.equal(scheduled.size, 0);
  const snapshot = host.last();
  assert(snapshot?.type === "state" && snapshot.state.deathmatch);
  assert.equal(snapshot.state.deathmatch.endsAt, null);
  assert.ok(deadline! > 2600);
  for (const [owner, player] of Object.entries(snapshot.state.deathmatch.players)) {
    assert(
      player.confirmed &&
        player.stake >= snapshot.state.deathmatch.minimumBet &&
        player.autoBet === 0,
    );
    const chips: readonly PlacedBetChip[] = snapshot.state.bets.filter(
      (chip) => chip.owner === owner,
    );
    assert.equal(
      chips.reduce((sum, chip) => sum + chip.amount, 0),
      player.stake,
    );
    assert.equal(new Set(chips.map(({ id }) => id)).size, chips.length);
  }
});

test("NPCの判断失敗時は既存BETを残し、締切処理で不足分を補う", () => {
  let fail = false;
  const { host, state, elapse, spinIds } = setup(() => {
    if (fail) throw new Error("NPC decision unavailable");
    return 0.11;
  });
  host.command({ type: "addNpc" });
  host.command({ type: "configureNpc", owner: "blue", preference: "strategic" });
  host.command({ type: "startGame" });
  elapse(4950);
  const stake = state.deathmatch!.players.blue!.stake;
  const placed = state.ledger.bets.filter(({ owner }) => owner === "blue");
  assert(stake > 0);
  const shortfall = Math.max(0, state.deathmatch!.minimumBet - stake);
  host.command({ type: "place", betId: "straight:0", values: [1000] });
  host.command({ type: "confirmBet" });
  fail = true;
  elapse(3000);
  assert.equal(state.round.phase, "open");
  assert.equal(state.deathmatch?.players.blue?.stake, stake);
  elapse(52050);
  assert.equal(state.round.phase, "closed");
  assert.equal(state.deathmatch?.players.blue?.autoBet, shortfall);
  assert(placed.every((chip) => state.ledger.bets.includes(chip)));
  assert.equal(spinIds.length, 1);
  assert.equal(state.deathmatch?.players.red?.totalBet, 1000);
});

test("ホスト退出後も他の観戦者は視聴でき、最後の観戦者が部屋を削除する", () => {
  const { room, host, state, connect, elapse, scheduled, deletes, cancellations } = setup();
  const guest = connect();
  for (let i = 0; i < 4; i++) host.command({ type: "addNpc" });
  host.command({ type: "startGame" });
  const match = state.deathmatch!;
  const pocket = 0;
  state.deathmatch = {
    ...match,
    players: {
      ...match.players,
      red: { ...match.players.red!, eliminated: true },
      blue: { ...match.players.blue!, eliminated: true },
    },
  };
  elapse(12000);
  assert.equal(state.round.phase, "closed");
  room.advance("spin");
  const id = state.round.id;
  const frame: WheelPhysicsState = {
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
  };
  room.publishWheel(id, frame);
  room.advance("result");
  room.beginSettlement();
  host.request({ type: "leave" });
  assert.equal(host.last()?.type, "left");
  assert.equal(deletes(), 0);
  assert.equal(({ ...state.round } as { phase: string }).phase, "settling");
  assert.equal(state.deathmatch?.players.red?.eliminated, true);
  assert.equal(guest.last()?.type, "state");
  guest.request({ type: "leave" });
  assert.equal(guest.last()?.type, "left");
  assert.equal(cancellations(), 1);
  assert.equal(deletes(), 1);
  assert.equal(scheduled.size, 0);
  room.expireSettlement(id);
  assert.equal(({ ...state.round } as { phase: string }).phase, "settling");
  assert.equal(connect().last()?.type, "roomClosed");
});

test("戦略は全ポケットの配当を使い、資金で賄えるBETを返す", () => {
  const bets = [
    { betId: "straight:0", amount: 100 },
    { betId: "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36", amount: 200 },
  ];
  const forecast = projectedAssets(2500, bets, "european");
  assert.equal(forecast.length, 37);
  assert.equal(Math.max(...forecast), 5800);
  assert.equal(Math.min(...forecast), 2200);
  assert.equal(forecast[0], 5800);
  assert.equal(Math.max(...forecast.filter((amount) => amount < 5800)), 2600);
  const { ledger, match } = startMatch(DEFAULT_GAME_SETTINGS.values, ["red", "blue"], 100);
  const chosen = chooseNpcPlan(
    { match, owner: "red", bets: [], variant: "american", personality: "aggressive", now: 4000 },
    () => 0.49,
  );
  assert(chosen);
  let placed = ledger;
  for (const { betId, amount } of chosen.best.wagers) {
    const funded = fundStake(placed, "red", amount);
    assert(funded);
    assert.equal(chipValue(placed.wallets.red.held), chipValue(funded.ledger.wallets.red.held));
    const next = applyBetCommand(
      funded.ledger,
      "red",
      { type: "place", betId, values: funded.values },
      false,
      "american",
    );
    assert.notEqual(next, funded.ledger);
    placed = next;
  }
  const stake = placed.bets.reduce((total, chip) => total + chip.amount, 0);
  assert(stake >= match.minimumBet);
  assert.equal(stake + chipValue(placed.wallets.red.held), match.players.red?.assets);
});

test("NPCの計画と締切BETは選んだジュエリー区分を維持する", () => {
  const { host, state, elapse } = setup();
  host.command({
    type: "updateSettings",
    settings: { ...DEFAULT_GAME_SETTINGS, variant: "jewelry" },
  });
  for (let index = 0; index < 5; index++) host.command({ type: "addNpc" });
  host.command({ type: "startGame" });
  const ruby = "straight:" + JEWEL_POCKETS[0].id;
  host.command({ type: "place", betId: ruby, values: [100] });
  elapse(60000);
  assert.equal(state.round.phase, "closed");
  for (const [owner, player] of Object.entries(state.deathmatch!.players)) {
    const placed = state.ledger.bets.filter((bet) => bet.owner === owner);
    assert(placed.length > 0);
    assert.equal(new Set(placed.map((bet) => jewelryBetCategory(bet.betId))).size, 1);
    assert.equal(
      placed.reduce((total, bet) => total + bet.amount, 0),
      player.stake,
    );
    if (owner === "red") assert(placed.every((bet) => bet.betId === ruby));
  }
});

test("締切時の自動BETは全宝石枠へ追加し、他の区分と混在させない", () => {
  const { host, state, elapse } = setup();
  host.command({
    type: "updateSettings",
    settings: { ...DEFAULT_GAME_SETTINGS, variant: "jewelry" },
  });
  for (let index = 0; index < 5; index++) host.command({ type: "addNpc" });
  host.command({ type: "startGame" });
  host.command({ type: "place", betId: ALL_JEWELS_BET_ID, values: [100] });
  elapse(60000);
  const player = state.deathmatch!.players.red!;
  const placed = state.ledger.bets.filter((bet) => bet.owner === "red");
  assert(placed.length > 1);
  assert(placed.every((bet) => bet.betId === ALL_JEWELS_BET_ID));
  assert.equal(
    placed.reduce((total, bet) => total + bet.amount, 0),
    player.stake,
  );
});
