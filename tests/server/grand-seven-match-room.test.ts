import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createDevDedicatedRooms } from "../../server/dev/dedicated-rooms.ts";
import { createGrandSevenGameRoom } from "../../server/core/games/grand-seven/engine.ts";
import { NPC_PERSONALITIES, type NpcRoster } from "../../shared/games/common/npc.ts";
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import { MAX_BALANCE } from "../../shared/games/grand-seven/rules.ts";
import { DEFAULT_GRAND_SEVEN_SETTINGS } from "../../shared/games/grand-seven/settings.ts";
import {
  countFaces,
  drawsOf,
  expectedDeck,
  fakeClock,
  grandSevenSeed,
  OWNERS,
  startTable,
  type Table,
} from "./helpers/grand-seven.ts";

type Owner = "red" | "blue";
const TO_SIX: GrandSevenFace[] = ["n02", "n03", "n04", "n05", "n06"];

/** 見る人で変わらない部分。 */
function shared(table: Table, owner: Owner) {
  const { me: _me, mine: _mine, serverTime: _time, ...rest } = table.seats.get(owner)!.state();
  return rest;
}

const errors = (replies: readonly { type: string }[]) =>
  replies.filter((reply) => reply.type === "error");

test("全員に同じ公開情報が届き、未確定の追加BETは本人にだけ届く", () => {
  const table = startTable({ humans: 2, npcs: ["strategic"] });
  assert.deepEqual(shared(table, "red"), shared(table, "blue"));
  const npc = table.state().players.find((entry) => entry.npc)!;
  assert.deepEqual(npc.npc, { number: 1, personality: "strategic" });

  const two = startTable();
  const [me, other] = two.state().order as [Owner, Owner];
  two.stack(["n00", "n12", ...TO_SIX]);
  two.turn(me);
  two.draw(me, 5);
  two.turn(me);
  const visible = () => {
    const { players, dealer, deck, discard, step } = two.seats.get(other)!.state();
    return { players, dealer, deck, discard, step };
  };
  const before = visible();
  two.bet(me, 317);
  assert.equal(two.seats.get(me)!.state().mine.pendingBet, 317);
  assert.equal(two.seats.get(other)!.state().mine.pendingBet, 0);
  assert.deepEqual(visible(), before);
  assert.deepEqual(shared(two, me), shared(two, other));
});

test("状態には山札の残り枚数だけがあり、並び、次のカード、内訳はない", () => {
  const table = startTable();
  table.stack(["n02", "n03", "plus10"], ["n10", "n09", "plus08"]);
  table.until((state) => state.phase === "turn");
  const state = table.state();
  assert.deepEqual(state.deck, { player: 89, dealer: 89 });
  const allowed = [
    "gameId serverTime host me phase round settings order active decision readyAt deadline",
    "deck discard players dealer step finishedAt mine",
  ].flatMap((keys) => keys.split(" "));
  assert.deepEqual(
    Object.keys(state).filter((key) => !allowed.includes(key)),
    [],
  );
  for (const seat of table.seats.values()) {
    const sent = JSON.stringify(seat.replies);
    assert.equal(sent.includes("plus10"), false);
    assert.equal(sent.includes("plus08"), false);
    assert.equal(sent.includes('"decks"'), false);
  }
});

test("参加者の合言葉でない接続は断る", () => {
  const table = startTable();
  for (const token of ["unknown-token", null]) {
    const stranger = table.open({ type: "join", name: "見知らぬ人", token });
    assert.deepEqual(stranger.replies, [{ type: "error", code: "rejected" }]);
    table.run();
    assert.equal(stranger.replies.length, 1);
  }
  assert.equal(table.state().players.length, 2);
});

test("違う試合や古い回の操作と、ホスト以外の再戦は断る", () => {
  const table = startTable({ settings: { rounds: 5 } });
  const [me] = table.state().order as [Owner];
  table.stack(["n02", "n03", "n04"]);
  table.turn(me);
  const seat = table.seats.get(me)!;
  const { gameId, decision } = seat.state();
  for (const message of [
    { type: "command", gameId: "other", decision, command: { type: "draw" } },
    { type: "command", gameId, decision: decision - 1, command: { type: "draw" } },
  ]) {
    const count = errors(seat.replies).length;
    seat.receive(message);
    assert.equal(errors(seat.replies).length, count + 1);
  }
  assert.equal(table.player(me).numbers.length, 1);
  assert.equal(table.command("red", { type: "rematch" }), false);
  table.finish();
  assert.equal(table.command("blue", { type: "rematch" }), false);
  assert.equal(table.state().phase, "finished");
  assert.equal(table.state().gameId, gameId);
});

test("切断しても時間切れで進み、入り直すと最新の状態になり、カードもBETも増えない", () => {
  const table = startTable();
  const [me, other] = table.state().order as [Owner, Owner];
  table.stack(["n02", "n03"]);
  table.turn(me);
  table.seats.get(me)!.disconnect();
  // 残った人の状態で進み具合を見る。
  const watch = table.seats.get(other)!;
  for (let count = 0; watch.state().active !== other; count++) {
    assert.ok(count < 100);
    table.run();
  }
  const latest = watch.state();
  assert.equal(latest.players.find((entry) => entry.id === me)!.connected, false);
  assert.equal(latest.players.find((entry) => entry.id === me)!.status, "cashedOut");
  for (let count = 0; count < 2; count++) {
    const back = table.connect(me);
    const state = back.state();
    assert.equal(state.phase, latest.phase);
    assert.equal(state.decision, latest.decision);
    assert.deepEqual(state.deck, latest.deck);
    assert.deepEqual(
      state.players.map(({ connected: _connected, ...rest }) => rest),
      latest.players.map(({ connected: _connected, ...rest }) => rest),
    );
  }
});

test("起き直した部屋は、保存した状態と締切から続ける", () => {
  const table = startTable();
  const [me] = table.state().order as [Owner];
  table.stack(["n02", "n03", "n04"]);
  table.turn(me);
  table.draw(me);
  const before = table.turn(me);
  assert.equal(table.saved()!.wake, before.deadline);
  table.restart();
  table.connect("red");
  table.connect("blue");
  const after = table.state();
  for (const key of ["gameId", "phase", "round", "decision", "readyAt", "deadline"] as const)
    assert.equal(after[key], before[key], key);
  assert.deepEqual(after.players, before.players);
  assert.deepEqual(after.deck, before.deck);
  table.run();
  assert.equal(table.clock.now(), before.deadline);
  assert.equal(table.player(me).status, "cashedOut");
});

test("再戦は接続中の人とNPCだけで始め、設定と性格を引き継ぎ、所持・累計・ラウンドを戻し、その人数で山札を作る", () => {
  const settings = { initialChips: 2_500, rounds: 5, turnSeconds: 15 } as const;
  const table = startTable({ humans: 2, npcs: ["gambler"], settings });
  assert.deepEqual(countFaces(table.match().decks.player), expectedDeck(3));
  const first = table.finish();
  table.seats.get("blue")!.disconnect();
  table.ok("red", { type: "rematch" });
  const next = table.state();
  assert.notEqual(next.gameId, first.gameId);
  // 出来事の番号は、再戦しても戻らない(画面は同じ番号を再生しない)。
  assert.ok(next.step!.seq > first.step!.seq);
  assert.equal(next.round, 1);
  assert.deepEqual(next.settings, settings);
  assert.deepEqual(next.players.map(({ id }) => id).sort(), ["green", "red"]);
  assert.equal(next.players.find((entry) => entry.npc)!.npc!.personality, "gambler");
  for (const entry of next.players) {
    assert.equal(entry.balance, 2_250);
    assert.equal(entry.totalBet, 250);
    assert.deepEqual([entry.numbers, entry.bonuses, entry.status], [[], [], "playing"]);
  }
  assert.deepEqual(countFaces(table.match().decks.player), expectedDeck(2));
  assert.deepEqual(countFaces(table.match().decks.dealer), expectedDeck(2));
});

test("接続中の人とNPCが2人未満なら、再戦できない", () => {
  const table = startTable({ settings: { rounds: 5 } });
  const first = table.finish();
  table.seats.get("blue")!.disconnect();
  assert.equal(table.command("red", { type: "rematch" }), false);
  assert.equal(table.state().phase, "finished");
  assert.equal(table.state().gameId, first.gameId);
});

test("再戦に加わらなかった人が後から入っても、断って試合は進む", () => {
  const table = startTable({ npcs: ["cautious"], settings: { rounds: 5 } });
  table.finish();
  table.seats.get("blue")!.disconnect();
  table.ok("red", { type: "rematch" });
  const late = table.open({ type: "join", name: "参加者", token: "blue-token" });
  assert.deepEqual(late.replies, [{ type: "error", code: "rejected" }]);
  assert.equal(table.finish().round, 5);
});

/** 共通の部屋が使う形の GRAND SEVEN。専用の部屋へ渡した内容を記録する。 */
function commonRoom() {
  const seeds: any[] = [];
  const game = createGrandSevenGameRoom({
    start: (seed) => void seeds.push(seed),
    canReturn: () => true,
    reset() {},
  });
  const start = async (humans: number, npcs: NpcRoster | undefined, settings?: unknown) =>
    game.start({
      host: "red",
      members: OWNERS.slice(0, humans).map((owner) => ({ owner, token: `${owner}-token` })),
      npcs,
      settings,
      replay: false,
    });
  return { game, seeds, start };
}

const roster = (count: number, from: number): NpcRoster =>
  Object.fromEntries(
    OWNERS.slice(from, from + count).map((owner, index) => [
      owner,
      { number: index + 1, preference: index === 0 ? "cautious" : "random" },
    ]),
  );

test("共通の部屋は、人1人以上で合計2〜6人の時に開始してNPCの性格と設定を渡し、1人だけでは始めない", async () => {
  const settings = { initialChips: 10_000, rounds: 10, turnSeconds: 45 };
  for (const [humans, npcs] of [
    [1, 1],
    [1, 5],
    [2, 0],
    [6, 0],
  ] as const) {
    const made = commonRoom();
    assert.equal(await made.start(humans, roster(npcs, humans), settings), true);
    assert.equal(made.seeds.length, 1);
    const seed = made.seeds[0];
    assert.equal(seed.host, "red");
    assert.equal(seed.members.length, humans);
    assert.deepEqual(seed.settings, settings);
    const passed = Object.values(seed.npcs ?? {}) as any[];
    assert.equal(passed.length, npcs);
    for (const npc of passed) assert.ok(Object.hasOwn(NPC_PERSONALITIES, npc.personality));
    if (npcs) assert.equal(seed.npcs[OWNERS[humans]!].personality, "cautious");
  }
  for (const [humans, npcs] of [
    [1, 0],
    [0, 2],
  ] as const) {
    const made = commonRoom();
    assert.equal(await made.start(humans, roster(npcs, humans), settings), false);
    assert.equal(made.seeds.length, 0);
  }
  assert.equal(commonRoom().game.closeAdmissionDuringTransition, true);
});

test("設定は決まった選択肢だけを受け付け、指定がなければ5,000・7ラウンド・30秒になる", async () => {
  const { game } = commonRoom();
  const settings = { initialChips: 2_500, rounds: 5, turnSeconds: 15 };
  assert.deepEqual(game.parseSettings?.(settings), settings);
  for (const wrong of [
    null,
    {},
    { ...settings, initialChips: 3_000 },
    { ...settings, rounds: 6 },
    { ...settings, turnSeconds: 20 },
  ])
    assert.equal(game.parseSettings?.(wrong), undefined, JSON.stringify(wrong));
  const made = commonRoom();
  await made.start(2, undefined, undefined);
  assert.deepEqual(made.seeds[0].settings, DEFAULT_GRAND_SEVEN_SETTINGS);
  assert.deepEqual(DEFAULT_GRAND_SEVEN_SETTINGS, {
    initialChips: 5_000,
    rounds: 7,
    turnSeconds: 30,
  });
});

test("試合中の専用の部屋からは共通の部屋へ戻れず、終わると戻れる", async () => {
  const clock = fakeClock();
  const rooms = createDevDedicatedRooms(clock);
  const transport = rooms.bindings("ABC123")["grand-seven"];
  await transport.start(grandSevenSeed({ settings: { rounds: 5 } }) as never);
  const room = rooms.find("grand-seven", "ABC123")!;
  assert.equal(await transport.canReturn(), false);
  for (let count = 0; room.getPhase() !== "finished"; count++) {
    assert.ok(count < 3_000);
    assert.equal(await transport.canReturn(), false);
    assert.ok(clock.next(), "次の予約がない");
  }
  assert.equal(await transport.canReturn(), true);
  await rooms.dispose();
});

test("2人から6人と、相手がNPCだけの場合で、最後のラウンドまで進む", () => {
  const personalities = ["cautious", "balanced", "strategic", "aggressive", "gambler"] as const;
  const lineups = [2, 3, 4, 5, 6].flatMap((size) => [
    { humans: size, npcs: [] },
    { humans: 1, npcs: personalities.slice(0, size - 1) },
  ]);
  for (const lineup of lineups) {
    const table = startTable(lineup);
    const state = table.finish();
    const label = `人${lineup.humans} NPC${lineup.npcs.length}`;
    assert.equal(state.round, 7, label);
    assert.equal(state.players.length, lineup.humans + lineup.npcs.length, label);
    assert.equal(table.steps.filter(({ event }) => event.type === "settlement").length, 7, label);
    assert.ok(
      state.players.some((entry) => entry.rank === 1),
      label,
    );
    for (const entry of state.players)
      assert.ok(
        Number.isInteger(entry.balance) && entry.balance >= 0 && entry.balance <= MAX_BALANCE,
        label,
      );
    assert.ok(drawsOf(table.steps).length > 0, label);
  }
});

test("断られた再戦や操作では、状態の後にrejectedが届き、最後に届くのがrejectedになる", () => {
  const table = startTable({ settings: { rounds: 5 } });
  const lastOf = (owner: Owner) => table.seats.get(owner)!.replies.at(-1);
  const rejected = { type: "error", code: "rejected" };
  // 番でない操作。
  const [me, other] = table.state().order as [Owner, Owner];
  table.turn(me);
  assert.equal(table.command(other, { type: "draw" }), false);
  assert.deepEqual(lastOf(other), rejected);
  table.finish();
  assert.equal(table.command("blue", { type: "rematch" }), false);
  assert.deepEqual(lastOf("blue"), rejected);
  table.seats.get("blue")!.disconnect();
  assert.equal(table.command("red", { type: "rematch" }), false);
  assert.deepEqual(lastOf("red"), rejected);
});
