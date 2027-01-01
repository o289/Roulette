import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import {
  recordJewel,
  settleJewelRace,
  startJewelRace,
} from "../../server/core/games/roulette/modes/jewel-race/rules.ts";
import { NPC_PERSONALITIES, type NpcPersonality } from "../../shared/games/common/npc.ts";
import { JEWEL_RACE } from "../../shared/games/roulette/modes/jewel-race.ts";
import { selectGameMode, readGameSettings } from "../../shared/games/roulette/settings.ts";
import { DOUBLE_ZERO, JEWEL_POCKETS } from "../../shared/games/common/roulette.ts";
import { ELIMINATION_MS, STANDINGS_MS } from "../../shared/round-timing.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { createPlayerRound } from "../../shared/games/common/state/player-chip-wallet.ts";
import { chooseJewelRacePlan } from "../../server/core/games/roulette/modes/jewel-race/npc-strategy.ts";

const settings = selectGameMode(undefined, JEWEL_RACE);
const [ruby, sapphire] = JEWEL_POCKETS;
const zeroBalance = createPlayerRound(() => ({
  2.5: 0,
  5: 0,
  10: 0,
  25: 0,
  100: 0,
  500: 0,
  1000: 0,
}));

test("JEWEL RACEはホイールを固定し、指定プリセットだけを受け付け、各ラウンドの宝石を一度だけ数える", () => {
  assert.equal(settings.variant, "jewelry");
  assert.equal(readGameSettings({ ...settings, variant: "american" }), null);
  assert.equal(readGameSettings({ ...settings, variant: undefined })?.variant, "jewelry");
  assert.equal(
    readGameSettings({ ...settings, values: { ...settings.values, jewelTarget: 4 } }),
    null,
  );
  const { match } = startJewelRace(settings.values, ["red", "blue"], 0);
  assert.equal(recordJewel(match, 2, DOUBLE_ZERO, 10), match);
  const first = recordJewel(match, 2, ruby.id, 10);
  assert.equal(recordJewel(first, 2, sapphire.id, 11), first);
  const second = recordJewel(first, 3, ruby.id, 20);
  assert.equal(second.competition?.jewels?.count, 2);
  const last = recordJewel(second, 4, sapphire.id, 30);
  assert.equal(last.competition?.jewels?.count, 3);
  assert.equal(recordJewel(last, 5, ruby.id, 40), last);
  assert.equal(last.result, null);
});

test("最後の宝石と同時脱落が起きても、直近の生存者を先に脱落した参加者より上位にする", () => {
  const { match } = startJewelRace(
    { ...settings.values, jewelTarget: 1 },
    ["red", "blue", "green"],
    0,
  );
  const prior = {
    ...match,
    players: {
      ...match.players,
      red: { ...match.players.red!, assets: 0, eliminated: true, totalBet: 10000 },
      blue: { ...match.players.blue!, totalBet: 2400 },
      green: { ...match.players.green!, totalBet: 3200 },
    },
  };
  const result = settleJewelRace(recordJewel(prior, 3, ruby.id, 20), zeroBalance, 3, 30);
  assert.deepEqual(result.result, { kind: "win", winners: ["green"] });
  assert.deepEqual(
    result.competition?.standings.map(({ owner, rank }) => [owner, rank]),
    [
      ["green", 1],
      ["blue", 2],
      ["red", 3],
    ],
  );
  const tied = {
    ...prior,
    players: { ...prior.players, blue: { ...prior.players.blue, totalBet: 3200 } },
  };
  const draw = settleJewelRace(tied, zeroBalance, 3, 30);
  assert.deepEqual(draw.result, { kind: "draw", winners: ["blue", "green"] });
  assert.equal(draw.competition?.jewels?.count, 0);
});

test("JEWEL RACEは各性格を反映し、最低額未満でも残り資産を全額賭けられる", () => {
  const { match } = startJewelRace(settings.values, ["red", "blue"], 0);
  const placed = recordJewel(recordJewel(match, 2, ruby.id, 1), 3, sapphire.id, 2);
  const before = {
    ...placed,
    players: { ...placed.players, blue: { ...placed.players.blue!, assets: 13 } },
  };
  for (const personality of Object.keys(NPC_PERSONALITIES) as NpcPersonality[]) {
    const plan = chooseJewelRacePlan(
      { match: before, bets: [], owner: "blue", now: 1000, variant: "jewelry", personality },
      () => 0.25,
      42,
      () => true,
    );
    assert.equal(
      plan?.best.wagers.reduce((sum, item) => sum + item.amount, 0),
      13,
    );
  }
});

test("両クライアントに同じ回数を表示し、最終宝石の配当を一度だけ処理してから再戦する", () => {
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  let time = 100;
  const scheduled = new Map<() => void, number>();
  const room = createRoom(state, undefined, { now: () => time });
  room.bindRoundDriver({
    after(delay, run) {
      scheduled.set(run, time + delay);
      return () => scheduled.delete(run);
    },
    playRound() {},
  });
  function connect(joinToken?: string) {
    const sent: RoomMessage[] = [];
    const connection = room.connect((message) => sent.push(message));
    const receive = (message: RoomRequest) => connection.receive(JSON.stringify(message));
    receive({ type: "join", token: joinToken });
    return {
      send: (message: RoomCommand) => receive({ ...message, roundId: state.round.id }),
      snapshot: () =>
        sent.filter((message) => message.type === "state" || message.type === "joined").at(-1)
          ?.state,
    };
  }
  function advance(ms: number) {
    const end = time + ms;
    for (;;) {
      const next = [...scheduled].sort(([, a], [, b]) => a - b)[0];
      if (!next || next[1] > end) break;
      time = next[1];
      scheduled.delete(next[0]);
      next[0]();
    }
    time = end;
  }
  const host = connect(token),
    guest = connect();
  host.send({
    type: "updateSettings",
    settings: { ...settings, values: { ...settings.values, minimumBet: 100, jewelTarget: 1 } },
  });
  host.send({ type: "startGame" });
  for (const [client, pocket] of [
    [host, ruby.id],
    [guest, 3],
  ] as const) {
    client.send({ type: "place", betId: "straight:" + pocket, values: [100] });
    client.send({ type: "confirmBet" });
  }
  assert.equal(state.round.phase, "closed");
  const id = state.round.id;
  room.advance("spin");
  room.publishWheel(id, {
    elapsed: 26,
    finished: true,
    spinning: false,
    result: ruby.id,
    ball: { x: 0.26, y: 0.05, z: 0 },
    ballRotation: { x: 0, y: 0, z: 0, w: 1 },
    ballSpeed: 0,
    rotorAngle: 0.2,
    rotorSpeed: 0,
    localRadius: 0.26,
    relativeSpeed: 0,
  });
  room.advance("result");
  assert.equal(room.advance("result"), null);
  assert.equal(host.snapshot()?.deathmatch?.competition?.jewels?.count, 1);
  assert.equal(guest.snapshot()?.deathmatch?.competition?.jewels?.count, 1);
  assert.equal(state.deathmatch?.players.red?.assets, 5000);
  assert.equal(state.deathmatch?.result, null);
  room.beginSettlement();
  room.expireSettlement(id);
  room.expireSettlement(id);
  advance(STANDINGS_MS + ELIMINATION_MS);
  assert.equal((state.round as { phase: string }).phase, "finished");
  assert.equal(state.deathmatch?.players.red?.assets, 5300 + 5000);
  assert.deepEqual(state.deathmatch?.result, { kind: "win", winners: ["red"] });
  assert.equal(state.statistics?.maxPayout, 5300);
  host.send({ type: "rematch" });
  assert.equal(state.deathmatch?.competition?.jewels?.count, 0);
  assert.equal(state.deathmatch?.competition?.jewels?.target, 1);
  assert.equal(state.deathmatch?.players.red?.assets, 5000);
  assert.equal(state.deathmatch?.result, null);
  assert.notEqual(state.round.id, id);
});
