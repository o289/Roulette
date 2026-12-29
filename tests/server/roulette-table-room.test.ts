// ROULETTE の卓(専用の部屋)は、共通の部屋から受け取った開始の内容で試合を進める。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  createRouletteTableRoom,
  newRouletteTableState,
  type RouletteTableSeed,
} from "../../server/core/games/roulette/room.ts";
import type { RoomState } from "../../server/core/room/room-state.ts";
import type { RoomMessage, RoomRequest, RoomCommand } from "../../shared/protocol.ts";
import { selectGameMode, type GameSettings } from "../../shared/games/roulette/settings.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { BLUFF, BLUFF_TIMING } from "../../shared/games/roulette/modes/bluff.ts";
import { chipValue } from "../../shared/games/common/state/chip-exchange.ts";

const redBet = "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36";

const HOST = "00000000-0000-4000-8000-000000000001";
const GUEST = "00000000-0000-4000-8000-000000000002";
const UNKNOWN = "00000000-0000-4000-8000-000000000009";

const seed = (
  settings: GameSettings = selectGameMode(undefined, DEATHMATCH),
): RouletteTableSeed => ({
  host: "red",
  members: [
    { owner: "red", token: HOST },
    { owner: "blue", token: GUEST },
  ],
  npcs: undefined,
  settings,
});

function setup(input = seed()) {
  let time = 100;
  const scheduled = new Map<() => void, number>();
  const spins: number[] = [];
  const prepared: number[] = [];
  let saves = 0;
  let cancels = 0;
  let deleted = 0;
  const state = newRouletteTableState(input);
  const room = createRouletteTableRoom(state, () => saves++, {
    now: () => time,
    random: () => 0.1,
    npcRandom: () => 0.33,
    onDelete: () => deleted++,
  });
  room.bindRoundDriver({
    after(delay, run) {
      scheduled.set(run, time + delay);
      return () => void scheduled.delete(run);
    },
    playRound: (id) => void spins.push(id),
    cancelRound: () => void cancels++,
    prepareBluff: (id) => void prepared.push(id),
  });
  function connect(token: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const request = (input: RoomRequest) => connection.receive(JSON.stringify(input));
    request({ type: "join", token });
    return {
      messages,
      request,
      disconnect: connection.disconnect,
      last: () => messages.at(-1)!,
      send: (command: RoomCommand) => request({ ...command, roundId: state.round.id }),
    };
  }
  function elapse(ms: number) {
    time += ms;
    for (const [run, due] of [...scheduled])
      if (due <= time) {
        scheduled.delete(run);
        run();
      }
  }
  /** 全員が同じ額を置いて確定する。 */
  function betAll(...players: ReturnType<typeof connect>[]) {
    for (const player of players) {
      const message = [...player.messages]
        .reverse()
        .find((m) => m.type === "state" || m.type === "joined")!;
      assert.ok(message.type === "state" || message.type === "joined");
      const match = message.state.deathmatch!;
      player.send({ type: "exchange", from: 1000, to: 100, count: 1 });
      const amount = Math.ceil(match.nextMinimumBet / 100);
      player.send({ type: "place", betId: redBet, values: Array(amount).fill(100) });
      player.send({ type: "confirmBet" });
    }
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
    return id;
  }
  return {
    state,
    room,
    connect,
    elapse,
    betAll,
    settle,
    spins,
    prepared,
    phase: (): string => state.round.phase,
    roundId: (): number => state.round.id,
    saves: () => saves,
    cancels: () => cancels,
    deleted: () => deleted,
  };
}

test("卓は、開始の内容の参加者を合言葉の席に座らせ、知らない合言葉を断る", () => {
  const table = setup();
  assert.equal(table.room.startFromCommon(), true);
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  for (const [player, owner, role] of [
    [host, "red", "host"],
    [guest, "blue", "participant"],
  ] as const) {
    const joined = player.messages[0]!;
    assert.ok(joined.type === "joined");
    assert.equal(joined.state.owner, owner);
    assert.equal(joined.state.role, role);
  }
  assert.deepEqual(table.connect(UNKNOWN).messages, [{ type: "error", code: "full" }]);
});

test("卓は、誰もつないでいなくても試合を始め、NPCを参加者に入れる", () => {
  const table = setup({ ...seed(), npcs: { green: { number: 1, preference: "random" } } });
  assert.equal(table.room.startFromCommon(), true);
  assert.equal(table.room.getPhase(), "playing");
  assert.deepEqual(Object.keys(table.state.deathmatch!.players).sort(), ["blue", "green", "red"]);
  assert.ok(table.state.npcs?.green?.personality);
  assert.equal(table.room.startFromCommon(), false);
});

test("卓は、全員がBETを確定すると締め切って回転を頼み、精算の演出がそろうと次の回へ進む", () => {
  const table = setup();
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  table.betAll(host, guest);
  assert.equal(table.phase(), "closed");
  assert.deepEqual(table.spins, [table.roundId()]);
  const id = table.settle(1);
  assert.equal(table.phase(), "settling");
  host.request({ type: "settlementDone", roundId: id });
  assert.equal(table.phase(), "settling");
  const before = chipValue(table.state.ledger.wallets.red.held);
  guest.request({ type: "settlementDone", roundId: id });
  assert.equal(table.phase(), "open");
  assert.equal(table.roundId(), id + 1);
  // 赤に賭けて 1 が出たので、配当が手持ちに入る。
  assert.ok(chipValue(table.state.ledger.wallets.red.held) > before);
});

test("卓は、同じ合言葉の新しい接続に席を渡し、古い接続へ知らせて命令を無視する", () => {
  const table = setup();
  table.room.startFromCommon();
  const old = table.connect(HOST);
  const next = table.connect(HOST);
  assert.deepEqual(old.last(), { type: "error", code: "replaced" });
  const joined = next.messages[0]!;
  assert.ok(joined.type === "joined");
  assert.equal(joined.state.owner, "red");
  const count = next.messages.length;
  old.send({ type: "exchange", from: 1000, to: 100, count: 1 });
  old.disconnect();
  assert.equal(next.messages.length, count);
  next.send({ type: "exchange", from: 1000, to: 100, count: 1 });
  assert.ok(next.messages.length > count);
  assert.equal(next.last().type, "state");
});

test("卓は、切断しても席を残し、同じ合言葉で戻れる", () => {
  const table = setup();
  table.room.startFromCommon();
  table.connect(HOST);
  table.connect(GUEST).disconnect();
  const back = table.connect(GUEST);
  assert.ok(back.messages[0]?.type === "joined");
  assert.equal(back.messages[0].state.owner, "blue");
});

test("卓は、試合中のゲストの退出を断り、ホストが退出すると閉じる", () => {
  const table = setup();
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  guest.request({ type: "leave", roundId: table.roundId() });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  host.request({ type: "leave", roundId: table.roundId() });
  assert.deepEqual(host.last(), { type: "left" });
  assert.deepEqual(guest.last(), { type: "roomClosed" });
  assert.equal(table.deleted(), 1);
});

test("卓は、順位戦が終わった後、ホストの再戦で新しい試合を始める", () => {
  const settings = selectGameMode(undefined, SIMPLE);
  const table = setup(seed(settings));
  table.room.startFromCommon();
  table.state.round = { ...table.state.round, phase: "finished" } as RoomState["round"];
  table.state.room = { ...table.state.room!, phase: "finished" };
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  const before = table.roundId();
  guest.send({ type: "rematch" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  host.send({ type: "rematch" });
  assert.equal(table.room.getPhase(), "playing");
  assert.equal(table.roundId(), before + 1);
});

test("卓は、参加した時と、BETの操作のたびに保存する", () => {
  const table = setup();
  table.room.startFromCommon();
  const started = table.saves();
  assert.ok(started > 0);
  const host = table.connect(HOST);
  const joined = table.saves();
  assert.ok(joined > started);
  host.send({ type: "exchange", from: 1000, to: 100, count: 1 });
  assert.ok(table.saves() > joined);
});

test("卓は、受付の時間が過ぎると、BETを締め切る", () => {
  const table = setup();
  table.room.startFromCommon();
  table.elapse(1);
  assert.equal(table.phase(), "open");
  table.elapse(table.state.deathmatch!.endsAt!);
  assert.equal(table.phase(), "closed");
});

test("卓は、回転が失敗した後、ホストだけがやり直せる", () => {
  const table = setup();
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  table.betAll(host, guest);
  table.room.advance("spin");
  table.room.failSpin(table.roundId());
  assert.equal(table.phase(), "retry");
  guest.send({ type: "start" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  const bets = table.state.ledger.bets.length;
  host.send({ type: "start" });
  assert.equal(table.spins.length, 2);
  assert.ok(bets > 0);
  assert.equal(table.state.ledger.bets.length, bets);
});

test("卓は、精算の演出を待っていた人が切断すると、残りがそろっていれば次へ進む", () => {
  const table = setup();
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  table.betAll(host, guest);
  const id = table.settle(1);
  host.request({ type: "settlementDone", roundId: id });
  assert.equal(table.phase(), "settling");
  guest.disconnect();
  assert.equal(table.phase(), "open");
  assert.equal(table.roundId(), id + 1);
});

test("卓は、順位戦の結果の画面でホストが退出しても閉じず、次の人がホストになる", () => {
  const table = setup(seed(selectGameMode(undefined, SIMPLE)));
  table.room.startFromCommon();
  table.state.round = { ...table.state.round, phase: "finished" } as RoomState["round"];
  table.state.room = { ...table.state.room!, phase: "finished" };
  assert.equal(table.room.getPhase(), "finished");
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  host.request({ type: "leave", roundId: table.roundId() });
  assert.deepEqual(host.last(), { type: "left" });
  assert.equal(table.deleted(), 0);
  const message = guest.last();
  assert.ok(message.type === "state");
  assert.equal(message.state.role, "host");
});

test("卓は、順位戦でない試合が終わった後、ホストの開始でもう一度始める", () => {
  const table = setup();
  table.room.startFromCommon();
  table.state.round = { ...table.state.round, phase: "finished" } as RoomState["round"];
  table.state.room = { ...table.state.room!, phase: "finished" };
  const host = table.connect(HOST);
  table.connect(GUEST);
  host.send({ type: "startGame" });
  assert.equal(table.room.getPhase(), "playing");
});

test("卓は、待機の画面の命令(NPCの追加、設定の変更)を断る", () => {
  const table = setup();
  table.room.startFromCommon();
  const host = table.connect(HOST);
  for (const command of [
    { type: "addNpc" },
    { type: "updateSettings", settings: selectGameMode(undefined, SIMPLE) },
    { type: "returnToFloor", transitionId: 1 },
  ] as const) {
    host.send(command);
    assert.deepEqual(host.last(), { type: "error", code: "rejected" }, command.type);
  }
  assert.equal(table.state.npcs, undefined);
  assert.equal(table.state.room?.settings.mode, "deathmatch");
});

test("卓の練習は、まだつないでいない参加者の確定も待ち、全員の確定で締め切る", () => {
  const table = setup(seed(selectGameMode(undefined, PRACTICE)));
  table.room.startFromCommon();
  const host = table.connect(HOST);
  host.send({ type: "place", betId: redBet, values: [100] });
  host.send({ type: "confirmBet" });
  assert.equal(table.phase(), "open");
  const guest = table.connect(GUEST);
  guest.send({ type: "confirmBet" });
  assert.equal(table.phase(), "closed");
});

test("卓の練習は、ホストだけが終了でき、回転を取りやめて待機に戻る", () => {
  const table = setup(seed(selectGameMode(undefined, PRACTICE)));
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  table.room.advance("spin");
  guest.request({ type: "endPractice" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  host.request({ type: "endPractice" });
  assert.equal(table.room.getPhase(), "waiting");
  assert.equal(table.cancels(), 1);
  const message = host.last();
  assert.ok(message.type === "state");
  assert.equal(message.accepted, "endPractice");
});

test("卓のBLUFFは、開始で回転の準備を頼み、役職の表示の後に受け付けて、投票できる", () => {
  const table = setup({
    ...seed(selectGameMode(undefined, BLUFF)),
    npcs: { green: { number: 1, preference: "random" } },
  });
  assert.equal(table.room.startFromCommon(), true);
  assert.deepEqual(table.prepared, [table.roundId()]);
  table.room.acceptBluffSpin(table.roundId(), { seed: 456789, pocket: 1 });
  assert.equal(table.phase(), "bluffRole");
  table.elapse(BLUFF_TIMING.role);
  assert.equal(table.phase(), "open");
  table.state.round = { ...table.state.round, phase: "bluffVoting" } as RoomState["round"];
  const host = table.connect(HOST);
  host.send({ type: "selectBluffVote", choice: "blue" });
  const message = host.last();
  assert.ok(message.type === "state");
  assert.equal(message.accepted, "selectBluffVote");
});

test("卓は、命令への返事の印を、命令した人にだけ付ける", () => {
  const table = setup();
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  host.send({ type: "exchange", from: 1000, to: 100, count: 1 });
  const mine = host.last();
  const others = guest.last();
  assert.ok(mine.type === "state" && others.type === "state");
  assert.equal(mine.accepted, "exchange");
  assert.equal(others.accepted, undefined);
});

test("卓は、精算の演出を待っていた脱落者が退出すると、残りがそろっていれば次へ進む", () => {
  const table = setup({ ...seed(), npcs: { green: { number: 1, preference: "random" } } });
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  table.elapse(table.state.deathmatch!.endsAt!);
  const match = table.state.deathmatch!;
  table.state.deathmatch = {
    ...match,
    players: { ...match.players, blue: { ...match.players.blue!, eliminated: true } },
  };
  const id = table.settle(1);
  host.request({ type: "settlementDone", roundId: id });
  assert.equal(table.phase(), "settling");
  guest.request({ type: "leave", roundId: id });
  assert.deepEqual(guest.last(), { type: "left" });
  assert.notEqual(table.phase(), "settling");
  assert.equal(table.state.settlement, null);
});

test("卓は、つないでいない人がいても、最初の受付の後の精算は待たない", () => {
  const table = setup();
  table.room.startFromCommon();
  const host = table.connect(HOST);
  table.elapse(table.state.deathmatch!.endsAt!);
  const id = table.settle(1);
  host.request({ type: "settlementDone", roundId: id });
  assert.notEqual(table.phase(), "settling");
});

test("卓の練習は、切断で残りが確定済みになると締め切る", () => {
  const table = setup(seed(selectGameMode(undefined, PRACTICE)));
  table.room.startFromCommon();
  const host = table.connect(HOST);
  const guest = table.connect(GUEST);
  host.send({ type: "confirmBet" });
  assert.equal(table.phase(), "open");
  guest.disconnect();
  assert.equal(table.phase(), "closed");
});
