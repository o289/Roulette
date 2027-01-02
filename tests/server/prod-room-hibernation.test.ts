// 本番の共通の部屋の休止(#248)。休止すると、メモリの内容は消え、保存と接続だけが残る。
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { packCheckpoint, unpackCheckpoint } from "../../server/prod/checkpoint-pack.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { prodRoom } from "./helpers/prod-room.ts";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2027-01-01T00:00:10Z");
const TOKEN = "00000000-0000-4000-8000-000000000000";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => void vi.useRealTimers());

type Prod = Awaited<ReturnType<typeof prodRoom>>;
type Player = Awaited<ReturnType<Prod["connect"]>>;

const latest = (player: Player) =>
  ([...player.sent]
    .reverse()
    .find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;

const tokenOf = (player: Player) =>
  (player.sent.find((message) => message.type === "joined") as { token: string }).token;

const flush = () => vi.advanceTimersByTimeAsync(0);

const roundId = (player: Player) => latest(player).round.id;

/** ホストと2人のゲストが、地図にいる部屋。 */
async function openRoom() {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  const blue = await room.connect();
  const green = await room.connect();
  return { room, host, blue, green };
}

async function enterGame(host: Player, gameId: string) {
  await host.send({
    type: "enterGame",
    gameId,
    roundId: roundId(host),
    transitionId: latest(host).floor!.transitionId + 1,
  });
}

async function ready(player: Player) {
  await player.send({
    type: "gameReady",
    roundId: roundId(player),
    transitionId: latest(player).floor!.transitionId,
  });
}

/** 専用の部屋のゲームの試合を始めた部屋。専用の部屋は、頼みを記録するだけの代わりの物。 */
async function startedGame(gameId: "splender-roulette" | "grand-seven") {
  const { room, host, blue, green } = await openRoom();
  await enterGame(host, gameId);
  for (const player of [host, blue, green]) await ready(player);
  await host.send({ type: "startSelectedGame", gameId, roundId: roundId(host) });
  await flush();
  assert.equal(latest(host).floor?.started, true, "開始していない");
  return { room, host, blue, green };
}

/**
 * 結果の画面で blue が切断し、待機に戻った ROULETTE の部屋。host と green はつながっている。
 * 卓の保存を終わった段階にして起き直した部屋を使うので、回転を待たない。
 */
async function returnedToWaiting() {
  const first = await openRoom();
  await first.host.send({ type: "startGame", roundId: roundId(first.host) });
  await flush();
  const [blueToken, greenToken] = [first.blue, first.green].map(tokenOf);
  const table = unpackCheckpoint(first.room.table.saved()) as {
    state: { room: { phase: string } };
  };
  table.state.room.phase = "finished";
  const room = await prodRoom({
    name: "ABC123",
    saved: structuredClone(first.room.saved()),
    savedTable: packCheckpoint(table),
  });
  const host = await room.connect(TOKEN);
  const blue = await room.connect(blueToken);
  const green = await room.connect(greenToken);
  await blue.close();
  await host.send({ type: "returnToWaiting", roundId: roundId(host) });
  await flush();
  assert.ok(!latest(host).floor?.started, "待機に戻っていない");
  return { room, host, blue, green, blueToken: blueToken! };
}

test("共通の部屋は、休止から起きても、つながっている人の席と役割を保ち、命令に答える", async () => {
  const { room, host, blue, green } = await openRoom();
  const before = [host, blue, green].map(latest);
  room.hibernate();

  await blue.send({ type: "addNpc", roundId: roundId(blue) });
  assert.deepEqual(blue.sent.at(-1), { type: "error", code: "rejected" }, "ゲストのまま");
  await host.send({ type: "addNpc", roundId: roundId(host) });
  const npc = latest(host).players!.find((owner) => !before[2]!.players!.includes(owner));
  assert.ok(npc, "NPC を足せない");
  for (const [index, player] of [host, blue, green].entries()) {
    const state = latest(player);
    assert.equal(state.owner, before[index]!.owner);
    assert.equal(state.role, before[index]!.role);
    assert.equal(state.host, before[0]!.owner);
    assert.deepEqual(state.players, [...before[2]!.players!, npc]);
  }

  // 試合中も同じ。
  const game = await startedGame("splender-roulette");
  game.room.hibernate();
  await game.blue.send({ type: "leave" });
  await flush();
  assert.equal(game.blue.sent.at(-1)?.type, "left");
  assert.equal(latest(game.host).floor?.started, true);
  assert.equal(latest(game.host).role, "host");
  assert.equal(latest(game.green).role, "participant");
  assert.deepEqual(latest(game.green).players, ["red", "green"]);
});

test("休止から起きた後に切断した人の席も、切断で休止から起きた時のその人の席も、今までと同じ決まりで空くか残る", async () => {
  // 待機中のゲストの席は空く。起きた後の切断と、切断で起きる場合。
  // 切断で起きる時は、切れた接続が一覧にない場合と、readyState 1 か 3 のまま残る場合がある。
  const closings = [
    { wakeByClose: false },
    { wakeByClose: true },
    { wakeByClose: true, listed: 1 },
    { wakeByClose: true, listed: 3 },
  ] as const;
  for (const closing of closings) {
    const { room, host, blue, green } = await openRoom();
    const blueToken = tokenOf(blue);
    room.hibernate();
    if (!closing.wakeByClose) await host.send({ type: "addNpc", roundId: 0 });
    await blue.close("listed" in closing ? closing.listed : undefined);
    assert.deepEqual(latest(host).players, ["red", "green"]);
    assert.deepEqual(latest(green).players, ["red", "green"]);
    const newcomer = await room.connect();
    assert.equal(latest(newcomer).owner, "blue", "空いた席に、ほかの人が座る");
    assert.notEqual(tokenOf(newcomer), blueToken);
  }

  // ホストの席は残る。
  {
    const { room, host, blue } = await openRoom();
    room.hibernate();
    await host.close();
    assert.deepEqual(latest(blue).players, ["blue", "green"]);
    assert.equal(latest(await room.connect()).owner, "black");
    const again = await room.connect(TOKEN);
    assert.equal(latest(again).owner, "red");
    assert.equal(latest(again).role, "host");
  }

  // 2人が同時に切れ、知らせが順に届いても、両方の席が空く。
  {
    const { room, host, blue, green } = await openRoom();
    room.hibernate();
    blue.drop();
    green.drop();
    await blue.close();
    await green.close();
    assert.deepEqual(latest(host).players, ["red"]);
    assert.equal(latest(await room.connect()).owner, "blue");
    assert.equal(latest(await room.connect()).owner, "green");
  }

  // 試合中の席は残り、同じ合言葉で戻れる。
  for (const closing of closings) {
    const { room, host, blue } = await startedGame("splender-roulette");
    const blueToken = tokenOf(blue);
    room.hibernate();
    if (!closing.wakeByClose) await host.send({ type: "addNpc", roundId: 0 });
    await blue.close("listed" in closing ? closing.listed : undefined);
    assert.deepEqual(latest(host).players, ["red", "green"]);
    assert.equal(latest(await room.connect(blueToken)).owner, "blue");
  }

  // close の知らせがなく、error の知らせだけが届いても、席は空く。
  {
    const { room, host, blue, green } = await openRoom();
    room.hibernate();
    await blue.error();
    await flush();
    assert.deepEqual(latest(host).players, ["red", "green"]);
    assert.deepEqual(latest(green).players, ["red", "green"]);
    const newcomer = await room.connect();
    assert.equal(latest(newcomer).owner, "blue");

    // 同じ接続の close が遅れて届いても、新しい人の席は空かず、期限も数え直さない。
    const expiresAt = room.alarmAt();
    vi.setSystemTime(Date.now() + HOUR);
    room.hibernate();
    await blue.close();
    await flush();
    assert.equal(room.alarmAt(), expiresAt, "期限を数え直した");
    await host.send({ type: "addNpc", roundId: roundId(host) });
    assert.equal(latest(newcomer).owner, "blue");
    assert.ok(latest(host).players!.includes("blue"), "新しい人の席が空いた");
  }

  // 最後の1人の切断で起きた時は、その人の席だけを扱い、前から残っている席は空けない。
  {
    const { room, host, green, blueToken } = await returnedToWaiting();
    await green.close();
    room.hibernate();
    await host.close();
    await flush();
    const again = await room.connect(blueToken);
    assert.equal(latest(again).owner, "blue");
    assert.equal(tokenOf(again), blueToken, "切断していた人の席が空いた");
    assert.deepEqual(latest(again).players, ["blue"]);
  }
});

test("休止から起きた後に同じ合言葉で入ると、古い接続は引き継ぎの知らせを受けて閉じる", async () => {
  const { room, host, blue } = await openRoom();
  const blueToken = tokenOf(blue);
  room.hibernate();

  const next = await room.connect(blueToken);
  assert.equal(latest(next).owner, "blue");
  assert.deepEqual(blue.sent.at(-1), { type: "error", code: "replaced" });
  assert.equal(blue.closedWith, 1000);

  // 古い接続が閉じかけのまま、もう一度休止しても、席は新しい接続のもの。
  room.hibernate();
  await next.send({ type: "leave" });
  assert.equal(next.sent.at(-1)?.type, "left", "新しい接続の命令が通らない");
  assert.deepEqual(latest(host).players, ["red", "green"]);

  // 古い接続の切断で起きても、新しい接続の席は空かない。
  const third = await openRoom();
  const replaced = third.blue;
  const again = await third.room.connect(tokenOf(replaced));
  third.room.hibernate();
  await replaced.close();
  await third.host.send({ type: "addNpc", roundId: roundId(third.host) });
  assert.equal(latest(again).owner, "blue");
  assert.ok(latest(third.host).players!.includes("blue"));
});

test("試合中の共通の部屋は、休止できる方法で接続を受け、時間待ちを残さない", async () => {
  for (const gameId of ["splender-roulette", "grand-seven"] as const) {
    const game = await startedGame(gameId);
    assert.deepEqual(game.room.acceptedAs(), Array(3).fill("hibernatable"), gameId);
    assert.equal(vi.getTimerCount(), 0, `開始の後に時間待ちが残る(${gameId})`);
    await game.blue.send({ type: "leave" });
    await flush();
    assert.equal(vi.getTimerCount(), 0, `退出の後に時間待ちが残る(${gameId})`);
    await game.green.close();
    assert.equal(vi.getTimerCount(), 0, `切断の後に時間待ちが残る(${gameId})`);
  }

  // ROULETTE は、返事を待つ退出(/leave)がある。
  const { room, host, blue } = await openRoom();
  await host.send({ type: "startGame", roundId: roundId(host) });
  await flush();
  assert.equal(latest(host).floor?.started, true);
  assert.deepEqual(room.acceptedAs(), Array(3).fill("hibernatable"));
  await blue.send({ type: "leave" });
  await flush();
  assert.ok(room.tableRequests.includes("/leave"));
  // 卓の締め切りの待ちは、卓を片付けて除く。残るのは、共通の部屋の待ちだけ。
  await room.table.reset();
  assert.equal(vi.getTimerCount(), 0, "返事を受けた後に時間待ちが残る");
});

test("休止から起きても、部屋の期限と、ゲームに入る途中の扱いは今までと同じ", async () => {
  // 起きただけでは期限を数え直さない。期限の時にも、つながっている部屋は消えない。
  const { room, host, blue, green } = await openRoom();
  const expiresAt = room.alarmAt();
  room.hibernate();
  vi.setSystemTime(NOW + HOUR);
  await host.send({ type: "addNpc", roundId: 0 });
  assert.equal(room.alarmAt(), expiresAt);
  room.hibernate();
  vi.setSystemTime(expiresAt!);
  await room.wake();
  assert.ok(room.saved(), "つながっている部屋が消えた");
  assert.equal(room.alarmAt(), expiresAt! + 24 * HOUR);

  // 切断で起きた時は、その時から数え直す。
  for (const player of [host, blue, green]) {
    room.hibernate();
    vi.setSystemTime(Date.now() + HOUR);
    await player.close();
    await flush();
    assert.equal(room.alarmAt(), Date.now() + 24 * HOUR);
  }
  room.hibernate();
  vi.setSystemTime(Date.now() + 24 * HOUR);
  await room.wake();
  assert.equal(room.saved(), undefined);

  // 起きた後も、全員の準備がそろえば入れ、20秒そろわなければ失敗になる。
  const entering = await openRoom();
  entering.room.hibernate();
  await enterGame(entering.host, "splender-roulette");
  await vi.advanceTimersByTimeAsync(19_999);
  assert.equal(latest(entering.host).floor?.phase, "transitioning");
  await vi.advanceTimersByTimeAsync(1);
  assert.equal(latest(entering.host).floor?.status, "failed");
  entering.room.hibernate();
  await enterGame(entering.host, "splender-roulette");
  for (const player of [entering.host, entering.blue, entering.green]) await ready(player);
  assert.equal(latest(entering.host).floor?.phase, "game");
  assert.equal(vi.getTimerCount(), 0);
});

test("ほかの人がつながったまま休止から起きても、待機に戻る時に切断していた人の席は残る", async () => {
  const { room, green, blueToken } = await returnedToWaiting();

  room.hibernate();
  assert.equal(latest(await room.connect()).owner, "black", "切断していた人の席は使わない");
  room.hibernate();
  await green.close();
  const again = await room.connect(blueToken);
  assert.equal(latest(again).owner, "blue");
  assert.equal(tokenOf(again), blueToken);
});

// ここから下は、接続の受け方を変えても、今の決まりが残ることを守る。
test("共通の部屋は、参加しない接続を5秒で閉じる", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const socket = await room.open();
  await vi.advanceTimersByTimeAsync(4_999);
  assert.equal(socket.closedWith, undefined);
  await vi.advanceTimersByTimeAsync(1);
  assert.equal(socket.closedWith, 1008);

  const joined = await room.connect(TOKEN);
  await vi.advanceTimersByTimeAsync(5_000);
  assert.equal(joined.closedWith, undefined);
});

test("共通の部屋は、文字でない内容と、大きすぎる内容を送る接続を閉じる", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const binary = await room.open();
  await binary.send(new ArrayBuffer(8));
  assert.equal(binary.closedWith, 1003);
  const large = await room.open();
  await large.send("あ".repeat(1_366));
  assert.equal(large.closedWith, 1009);
  assert.deepEqual(large.sent as unknown as RoomMessage[], []);
});
