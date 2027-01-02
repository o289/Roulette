import assert from "node:assert/strict";
import { afterEach, beforeAll, beforeEach, test, vi } from "vite-plus/test";
import { initialChips } from "../../server/core/games/roulette/modes/deathmatch/rules.ts";
import { CHIP_DENOMINATIONS } from "../../shared/games/common/state/chip-model.ts";
import { WheelPhysics } from "../../shared/games/common/wheel/wheel-physics.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { BLUFF, BLUFF_TIMING } from "../../shared/games/roulette/modes/bluff.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { selectGameMode, type GameSettings } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage } from "../../shared/protocol.ts";
import type { ViewState as RoomSnapshot } from "./helpers/roulette-view.ts";
import { prodRoom, prodSplenderRoom } from "./helpers/prod-room.ts";

// ホイールの計算(WASM)の最初の読み込みは時間がかかるので、時計を偽物にする前に済ませる。
beforeAll(async () => (await WheelPhysics.create("european")).dispose(), 60_000);
// ホイールの計算は performance.now で時間を測るので、これも偽物にする。
beforeEach(
  () =>
    void vi.useFakeTimers({
      toFake: ["Date", "performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    }),
);
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

type Room = Awaited<ReturnType<typeof prodRoom>>;
type Player = Awaited<ReturnType<Room["connect"]>>;
const TOKEN = "00000000-0000-4000-8000-000000000000";
const RED = "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36";
const BLACK = "outside:2-4-6-8-10-11-13-15-17-20-22-24-26-28-29-31-33-35";

const latest = (sent: RoomMessage[]) =>
  ([...sent].reverse().find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;
const phaseOf = (player: Player) => latest(player.sent).round.phase;
const tokenOf = (player: Player) => player.sent.find((message) => message.type === "joined")!.token;

/** 時間を進めながら、予約の時刻が来たら部屋を起こす。`done` になったら止める。 */
async function run(room: Room, done: () => boolean) {
  for (let step = 0; step < 2000 && !done(); step++) {
    await vi.advanceTimersByTimeAsync(100);
    // ホイールの準備(WASM)は本物の非同期なので、偽物にしていない setImmediate で待つ。
    await new Promise((resolve) => setImmediate(resolve));
    await room.wake();
  }
  assert.ok(done());
}

/** 保存した内容から部屋を起き直し、ホストが入り直す。 */
async function restore(room: Room) {
  const restored = await prodRoom({
    name: "ABC123",
    saved: structuredClone(room.saved()),
    savedTable: structuredClone(room.table.saved()),
  });
  return { room: restored, host: await restored.connect(TOKEN) };
}

/**
 * 予約の時刻まで時計だけを進めて、部屋を起こす。
 * 時間を進めると起き直した部屋の中のタイマーでも次へ進むので、予約の働きだけを確かめる。
 */
async function wakeAtAlarm(room: Room) {
  const alarmAt = room.table.alarmAt();
  // 段階の予約がなければ、24時間後の部屋の期限が予約されている。
  assert.ok(alarmAt !== null && alarmAt < Date.now() + 60 * 60 * 1000, "段階の予約がない");
  vi.setSystemTime(alarmAt);
  await room.wake();
}

async function startedRoom(settings: GameSettings, guests = 1) {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  const players = [host];
  for (let index = 0; index < guests; index++) players.push(await room.connect());
  host.send({ type: "updateSelectedGameSettings", gameId: "roulette", roundId: 1, settings });
  host.send({ type: "startGame", roundId: 1 });
  await vi.advanceTimersByTimeAsync(0);
  return { room, host, players };
}

function bet(player: Player, betId: string, values: (2.5 | 5 | 10 | 25 | 100 | 500 | 1000)[]) {
  const roundId = latest(player.sent).round.id;
  player.send({ type: "place", roundId, betId, values });
  player.send({ type: "confirmBet", roundId });
}

test("受付の途中で起き直した本番の部屋は、受付の時間が過ぎると、予約でBETを締め切る", async () => {
  const { room, host } = await startedRoom(selectGameMode(undefined, SIMPLE));
  const restored = await restore(room);
  assert.equal(phaseOf(restored.host), "open");
  const endsAt = latest(host.sent).deathmatch!.endsAt!;
  await wakeAtAlarm(restored.room);
  assert.equal(Date.now(), endsAt);
  assert.equal(phaseOf(restored.host), "closed");
});

test("順位の発表の途中で本番の部屋が起き直しても、予約で次の回へ進む", async () => {
  const { room, host, players } = await startedRoom(selectGameMode(undefined, SIMPLE));
  for (const player of players) bet(player, RED, [100, 100, 100]);
  await run(room, () => phaseOf(host) === "presentation");
  const roundId = latest(host.sent).round.id;
  const restored = await restore(room);
  assert.equal(phaseOf(restored.host), "presentation");
  await wakeAtAlarm(restored.room);
  assert.equal(phaseOf(restored.host), "open");
  assert.ok(latest(restored.host.sent).round.id > roundId);
});

test("脱落の演出の途中で本番の部屋が起き直しても、予約で次へ進む", async () => {
  const settings = selectGameMode(undefined, SIMPLE);
  const { room, host, players } = await startedRoom(settings);
  // 全額を赤と黒に分けて賭けるので、どの目が出ても1人以上の資産が0になる。
  const held = initialChips(settings.values.initialFunds);
  const all = CHIP_DENOMINATIONS.flatMap((value) => Array<typeof value>(held[value]).fill(value));
  bet(players[0], RED, all);
  bet(players[1], BLACK, all);
  await run(room, () => phaseOf(host) === "elimination");
  const restored = await restore(room);
  assert.equal(phaseOf(restored.host), "elimination");
  await wakeAtAlarm(restored.room);
  assert.equal(phaseOf(restored.host), "presentation");
  assert.equal(latest(restored.host.sent).deathmatch!.elimination, undefined);
});

test("BLUFFの議論、投票の公開、正体の公開の途中で本番の部屋が起き直しても、予約で次へ進む", async () => {
  const { room, host, players } = await startedRoom(selectGameMode(undefined, BLUFF), 2);
  await run(room, () => phaseOf(host) === "open");
  for (const player of players) bet(player, RED, [100, 100, 100]);
  await run(room, () => phaseOf(host) === "bluffDiscussion");

  const discussion = await restore(room);
  await wakeAtAlarm(discussion.room);
  assert.equal(phaseOf(discussion.host), "bluffVoting");
  // 投票は、開始から一定の時間が過ぎると、ホストが締め切れる。
  vi.setSystemTime(Date.now() + BLUFF_TIMING.hostClose);
  discussion.host.send({ type: "closeBluffVote", roundId: latest(discussion.host.sent).round.id });
  assert.equal(phaseOf(discussion.host), "bluffVotes");

  const votes = await restore(discussion.room);
  await wakeAtAlarm(votes.room);
  assert.equal(phaseOf(votes.host), "bluffIdentity");

  const identity = await restore(votes.room);
  await wakeAtAlarm(identity.room);
  assert.equal(phaseOf(identity.host), "settling");
});

test("役職の表示の途中で起き直した本番の部屋は、予約で受付へ進む", async () => {
  const { room, host } = await startedRoom(selectGameMode(undefined, BLUFF), 2);
  assert.equal(phaseOf(host), "bluffRole");
  const restored = await restore(room);
  await wakeAtAlarm(restored.room);
  assert.equal(phaseOf(restored.host), "open");
});

test("回転が終わらない本番の部屋は、予約でやり直しになる", async () => {
  const { room, host, players } = await startedRoom(selectGameMode(undefined, SIMPLE));
  for (const player of players) bet(player, RED, [100, 100, 100]);
  await run(room, () => phaseOf(host) === "spinning");
  // 時計だけを進めるので、回転は終わらない。
  await wakeAtAlarm(room);
  assert.equal(phaseOf(host), "retry");
});

test("BLUFFの回転が終わらない本番の部屋は、予約で回転をやり直して議論へ進む", async () => {
  const { room, host, players } = await startedRoom(selectGameMode(undefined, BLUFF), 2);
  await run(room, () => phaseOf(host) === "open");
  for (const player of players) bet(player, RED, [100, 100, 100]);
  await run(room, () => phaseOf(host) === "spinning");
  // 元の回転のタイマーを止め、予約で起こした分だけが進むようにする。
  vi.clearAllTimers();
  await wakeAtAlarm(room);
  assert.equal(phaseOf(host), "spinning");
  await run(room, () => phaseOf(host) === "bluffDiscussion");
});

test("フロアの移動中に本番の部屋が起き直すと、移動は失敗してフロアに戻る", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  host.send({ type: "enterGame", roundId: 1, gameId: "splender-roulette", transitionId: 1 });
  assert.equal(latest(host.sent).floor!.phase, "transitioning");
  const restored = await restore(room);
  assert.equal(latest(restored.host.sent).floor!.phase, "floor");
  assert.equal(latest(restored.host.sent).floor!.status, "failed");
});

test("待機中の本番の部屋が起き直すと、ホスト以外は前の合言葉で席に戻れない", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  await room.connect(TOKEN);
  const guest = await room.connect();
  const restored = await restore(room);
  const again = await restored.room.connect(tokenOf(guest));
  assert.notEqual(tokenOf(again), tokenOf(guest));
});

test("試合中の本番の部屋が起き直しても、参加者は同じ席に戻れる", async () => {
  const { room, players } = await startedRoom(selectGameMode(undefined, SIMPLE));
  const restored = await restore(room);
  const again = await restored.room.connect(tokenOf(players[1]));
  assert.equal(tokenOf(again), tokenOf(players[1]));
  assert.equal(latest(again.sent).owner, latest(players[1].sent).owner);
});

test("練習中の本番の部屋が起き直しても、参加者は同じ席に戻れる", async () => {
  const { room, host, players } = await startedRoom(selectGameMode(undefined, PRACTICE));
  assert.ok(latest(host.sent).practice, "練習が始まっていない");
  const restored = await restore(room);
  const again = await restored.room.connect(tokenOf(players[1]));
  assert.equal(tokenOf(again), tokenOf(players[1]));
  assert.equal(latest(again.sent).owner, latest(players[1].sent).owner);
});

test("SPLENDERの対戦中に本番の部屋が起き直しても、参加者は同じ席に戻れる", async () => {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  const guest = await room.connect();
  const roundId = () => latest(host.sent).round.id;
  const gameId = "splender-roulette";
  host.send({ type: "enterGame", roundId: roundId(), gameId, transitionId: 1 });
  host.send({ type: "gameReady", roundId: roundId(), transitionId: 1 });
  guest.send({ type: "gameReady", roundId: roundId(), transitionId: 1 });
  host.send({ type: "startSelectedGame", roundId: roundId(), gameId });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(latest(host.sent).floor!.started, true);
  const restored = await restore(room);
  const again = await restored.room.connect(tokenOf(guest));
  assert.equal(tokenOf(again), tokenOf(guest));
  assert.equal(latest(again.sent).owner, latest(guest.sent).owner);
});

test("起き直したSPLENDERの本番の卓は、同じ合言葉で席に戻れて、予約で受付を締め切る", async () => {
  // Workers の performance.now は Date.now と同じ起点なので、テストでもそろえる。
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
  const table = await prodSplenderRoom();
  await table.start({
    host: "red",
    members: [
      { id: "red", token: "red-token", name: "ホスト" },
      { id: "blue", token: "blue-token", name: "参加者" },
    ],
    settings: defaultSplenderSettings(),
  });
  const restored = await prodSplenderRoom(structuredClone(table.saved()));
  const player = await restored.connect("blue-token");
  const phase = () => {
    const message = [...player.sent].reverse().find((reply) => reply.type === "state");
    assert.ok(message?.type === "state");
    return message.state.phase;
  };
  assert.ok(player.sent.some((reply) => reply.type === "joined"));
  assert.equal(phase(), "betting");
  const alarmAt = restored.alarmAt();
  assert.ok(alarmAt !== null && alarmAt > Date.now(), "受付の予約がない");
  vi.setSystemTime(alarmAt);
  await restored.wake();
  // 起こされた卓は、締め切りを0ミリ秒後のタイマーで実行する。
  await vi.advanceTimersByTimeAsync(0);
  const next = phase();
  // 誰もBETしていないので、回転せずに手番になる。
  assert.equal(next, "choosing");
  // 予約で進んだ後の内容も保存される。
  const saved = restored.saved() as { match: { phase: string } };
  assert.equal(saved.match.phase, next);
});
