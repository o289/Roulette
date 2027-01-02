// 共通の部屋から ROULETTE の卓への連絡(開始、再戦、退出、戻る、中止)と、失敗した時の動き(#247)。
import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import {
  RED_TOKEN,
  ROOM,
  commonWithTable,
  deferred,
  enter,
  settle,
} from "./helpers/roulette-table.ts";

const rejected = { type: "error", code: "rejected" };
const practice = selectGameMode(undefined, PRACTICE);

const leave = (player: { request(value: object): void }) => player.request({ type: "leave" });

test("卓が断る退出は、共通の部屋でも断り、席が残る", async () => {
  const game = commonWithTable();
  game.start();
  leave(game.guest);
  await settle();
  assert.deepEqual(game.guest.last(), rejected);
  assert.equal(game.state.sessions.blue, game.guest.token);
  assert.equal(game.table(game.guest).latest().owner, "blue");
});

test("卓が部屋を残すと答えた退出では、ホストは次の人に移る", async () => {
  const asked = vi.fn((_owner: string, _nextHost?: string) => ({ allowed: true, keepRoom: true }));
  const game = commonWithTable(() => ({ leave: asked }));
  game.start();
  leave(game.host);
  await settle();
  assert.deepEqual(asked.mock.calls, [["red", "blue"]]);
  assert.deepEqual(game.host.last(), { type: "left" });
  assert.equal(game.deleted(), 0);
  assert.equal(game.state.hostToken, game.guest.token);
  assert.equal(game.guest.latest().role, "host");
  assert.equal(game.state.sessions.red, undefined);
});

for (const [name, answer] of [
  ["失敗が返る", () => Promise.reject(new Error("unavailable"))],
  ["返事がない", () => new Promise<never>(() => {})],
] as const) {
  test(`卓に連絡できない時、ホスト以外の退出は断り、席も試合も変えない(${name})`, async () => {
    const reset = vi.fn();
    const game = commonWithTable(() => ({ leave: answer, reset }));
    game.start(practice);
    const floor = structuredClone(game.state.floor);
    leave(game.guest);
    await game.expire();
    assert.deepEqual(game.guest.last(), rejected);
    assert.equal(game.state.sessions.blue, game.guest.token);
    assert.deepEqual(game.state.floor, floor);
    assert.equal(reset.mock.calls.length, 0);
    assert.equal(game.table(game.guest).latest().practice?.playerCount, 2);
  });

  test(`卓に連絡できない時も、ホストは退出でき、部屋が閉じて全員に届く(${name})`, async () => {
    const game = commonWithTable(() => ({ leave: answer }));
    game.start(practice);
    leave(game.host);
    await game.expire();
    assert.deepEqual(game.host.last(), { type: "left" });
    assert.deepEqual(game.guest.last(), { type: "roomClosed" });
    assert.equal(game.deleted(), 1);
  });
}

for (const [name, settings, stays] of [
  ["認められた時は、どちらからも外れる", practice, false],
  ["断られた時は、どちらにも残る", undefined, true],
] as const)
  test(`退出の問い合わせ中に同じ人が切断しても、共通の席と卓の参加者が食い違わない(${name})`, async () => {
    const gate = deferred<void>();
    const game = commonWithTable((real) => ({
      async leave(owner, nextHost) {
        await gate.promise;
        return real.leave!(owner, nextHost);
      },
    }));
    game.start(settings);
    leave(game.guest);
    game.guest.disconnect();
    gate.resolve();
    await settle();
    assert.equal(game.state.sessions.blue, stays ? game.guest.token : undefined);
    assert.equal(game.table(game.guest).last()?.type === "error", !stays);
  });

test("返事が届かなかったホスト以外の退出は、もう一度送ると完了する", async () => {
  let calls = 0;
  const game = commonWithTable((real) => ({
    async leave(owner, nextHost) {
      const reply = await real.leave!(owner, nextHost);
      if (calls++ === 0) throw new Error("reply lost");
      return reply;
    },
  }));
  game.start(practice);
  leave(game.guest);
  await settle();
  assert.deepEqual(game.guest.last(), rejected);
  assert.equal(game.state.sessions.blue, game.guest.token);
  leave(game.guest);
  await settle();
  assert.deepEqual(game.guest.last(), { type: "left" });
  assert.equal(game.state.sessions.blue, undefined);
  assert.equal(game.table(game.host).latest().practice?.playerCount, 1);
});

for (const [name, fail] of [
  [
    "その場で例外になる",
    () => {
      throw new Error("unavailable");
    },
  ],
  ["失敗が返る", () => Promise.reject(new Error("unavailable"))],
] as const)
  test(`卓の開始に失敗すると、待機のままで、もう一度始められる(${name})`, async () => {
    let calls = 0;
    const game = commonWithTable((real) => ({
      start(seed) {
        if (calls++ === 0) return fail();
        return real.start(seed);
      },
    }));
    game.host.send({ type: "startGame" });
    await settle();
    assert.deepEqual(game.host.last(), rejected);
    assert.ok(!game.state.floor.started);
    game.host.send({ type: "startGame" });
    await settle();
    assert.equal(game.state.floor.started, true);
    assert.equal(game.table(game.host).latest().room?.phase, "playing");
  });

test("開始の返事の前にホストが切断しても、同じ合言葉で戻ると試合に入れる", async () => {
  const gate = deferred<void>();
  const game = commonWithTable((real) => ({
    async start(seed) {
      await real.start(seed);
      await gate.promise;
    },
  }));
  game.host.send({ type: "startGame" });
  game.host.disconnect();
  gate.resolve();
  await settle();
  const again = enter(game.room, game.host.token);
  assert.equal(again.latest().floor?.started, true);
  assert.equal(again.latest().role, "host");
  assert.equal(game.table(again).latest().room?.phase, "playing");
});

test("開始の返事の前にホストが切断しても、同じ合言葉で戻ると試合に入れる(ゲストが切断した時も、席が残る)", async () => {
  const gate = deferred<void>();
  const game = commonWithTable((real) => ({
    async start(seed) {
      await real.start(seed);
      await gate.promise;
    },
  }));
  game.host.send({ type: "startGame" });
  game.guest.disconnect();
  assert.equal(game.state.sessions.blue, game.guest.token, "返事を待つ間は、席を空けない");
  gate.resolve();
  await settle();
  const again = enter(game.room, game.guest.token);
  assert.equal(again.latest().owner, "blue");
  assert.equal(again.latest().floor?.started, true);
  assert.equal(game.table(again).latest().owner, "blue");
});

/** 卓の開始の返事を、`answer` を呼ぶまで待たせる。`fail` なら、開始に失敗させる。 */
function slowStart() {
  const gate = deferred<boolean>();
  const game = commonWithTable((real) => ({
    async start(seed) {
      if (await gate.promise) throw new Error("unavailable");
      await real.start(seed);
    },
  }));
  game.host.send({ type: "updateSelectedGameSettings", gameId: "roulette", settings: practice });
  game.host.send({ type: "startGame" });
  return {
    ...game,
    async answer({ fail = false } = {}) {
      gate.resolve(fail);
      await settle();
    },
  };
}

test("開始の返事を待つ間のホスト以外の退出は断り、共通の席と卓の参加者が食い違わない", async () => {
  const game = slowStart();
  game.guest.send({ type: "leave" });
  assert.deepEqual(game.guest.last(), rejected);
  assert.equal(game.state.sessions.blue, game.guest.token);
  await game.answer();
  assert.equal(game.guest.latest().floor?.started, true, "断られた人にも、開始が届く");
  assert.equal(game.table(game.guest).latest().owner, "blue");
  assert.equal(game.table(game.host).latest().practice?.playerCount, 2);
  // 始まった後は、いつもの退出ができ、卓の参加者からも外れる。
  game.guest.send({ type: "leave" });
  await settle();
  assert.deepEqual(game.guest.last(), { type: "left" });
  assert.equal(game.state.sessions.blue, undefined);
  assert.equal(game.table(game.host).latest().practice?.playerCount, 1);
});

test("開始の返事を待つ間に断った退出は、開始が失敗した後にもう一度送ると完了する", async () => {
  const game = slowStart();
  game.guest.send({ type: "leave" });
  assert.deepEqual(game.guest.last(), rejected);
  await game.answer({ fail: true });
  assert.ok(!game.state.floor.started);
  game.guest.send({ type: "leave" });
  assert.deepEqual(game.guest.last(), { type: "left" });
  assert.equal(game.state.sessions.blue, undefined);
});

test("開始の返事を待つ間でも、ホストは退出でき、後から始まった卓は片付ける", async () => {
  const game = slowStart();
  game.host.send({ type: "leave" });
  assert.deepEqual(game.host.last(), { type: "left" });
  assert.deepEqual(game.guest.last(), { type: "roomClosed" });
  await game.answer();
  assert.equal(game.deleted(), 1);
  assert.equal(game.dedicated.find("roulette", ROOM), undefined);
});

test("SPLENDER の開始の返事を待つ間の退出は、今までどおり受け付ける", async () => {
  const gate = deferred<void>();
  const state = createWaitingRoomState(RED_TOKEN);
  state.floor = { phase: "game", targetGameId: "splender-roulette", transitionId: 1 } as never;
  const room = createRoom(state, undefined, {
    casinoGames: {
      "splender-roulette": { start: () => gate.promise, canReturn: () => true, reset() {} },
    },
  });
  const host = enter(room, RED_TOKEN);
  const guest = enter(room);
  host.send({ type: "startSelectedGame", gameId: "splender-roulette" });
  guest.send({ type: "leave" });
  assert.deepEqual(guest.last(), { type: "left" });
  assert.equal(state.sessions.blue, undefined);
  gate.resolve();
  await settle();
  assert.equal(state.floor.started, true);
});

const broken = () => Promise.reject(new Error("unavailable"));

test("卓に連絡できない時は、戻る操作と練習の終了を断り、状態を変えない", async () => {
  const reset = vi.fn();
  const game = commonWithTable(() => ({ canReturn: broken, abort: broken, reset }));
  game.start(practice);
  game.state.floor = { ...game.state.floor, phase: "game", targetGameId: "roulette" };
  const floor = structuredClone(game.state.floor);
  const sessions = { ...game.state.sessions };
  for (const command of [
    { type: "returnToWaiting" },
    { type: "returnToSettings" },
    { type: "returnToFloor", transitionId: floor.transitionId },
    { type: "abortMatch" },
  ]) {
    const count = game.host.sent.length;
    game.host.send(command);
    await settle();
    assert.deepEqual(game.host.sent.slice(count), [rejected], command.type);
    assert.deepEqual(game.state.floor, floor, command.type);
    assert.deepEqual(game.state.sessions, sessions, command.type);
  }
  assert.equal(reset.mock.calls.length, 0);
});

test("卓に連絡できない時は、戻る操作と練習の終了を断り、状態を変えない(練習の終了に返事がない)", async () => {
  const game = commonWithTable(() => ({ abort: () => new Promise<never>(() => {}) }));
  game.start(practice);
  const floor = structuredClone(game.state.floor);
  game.host.request({ type: "abortMatch" });
  await game.expire();
  assert.deepEqual(game.host.last(), rejected);
  assert.deepEqual(game.state.floor, floor);
});

test("卓に試合がない時も、退出と練習の終了ができる(練習の終了とホスト以外の退出)", async () => {
  const game = commonWithTable();
  game.start(practice);
  game.dedicated.discard(ROOM);
  leave(game.guest);
  await settle();
  assert.deepEqual(game.guest.last(), { type: "left" });
  game.host.request({ type: "abortMatch" });
  await settle();
  assert.equal(game.state.floor.phase, "floor");
  assert.ok(!game.state.floor.started);
});

test("卓に試合がない時も、退出と練習の終了ができる(ホストの退出は部屋を閉じる)", async () => {
  const game = commonWithTable();
  game.start(practice);
  game.dedicated.discard(ROOM);
  leave(game.host);
  await settle();
  assert.deepEqual(game.guest.last(), { type: "roomClosed" });
  assert.equal(game.deleted(), 1);
});

/**
 * 結果の画面の代わり。開始は成功したことにして、次の試合の返事を差し替える。
 * 3人目は、結果の画面で切断している。
 */
function results(next: (request: number) => boolean | Promise<boolean>, status?: () => unknown) {
  const requests: number[] = [];
  const reset = vi.fn();
  const game = commonWithTable(() => ({
    start() {},
    reset,
    next: (seed) => {
      requests.push(seed.request);
      return next(seed.request);
    },
    status: (status ?? (() => ({ phase: "finished" }))) as never,
  }));
  const absent = enter(game.room);
  game.start();
  absent.disconnect();
  return { ...game, absent, requests, reset };
}

test("再戦に失敗すると、結果の画面のまま席も変わらず、もう一度再戦できる", async () => {
  let calls = 0;
  const game = results(() => {
    if (calls++ === 0) return Promise.reject(new Error("unavailable"));
    return true;
  });
  const floor = structuredClone(game.state.floor);
  const sessions = { ...game.state.sessions };
  game.host.send({ type: "rematch" });
  await settle();
  assert.deepEqual(game.host.last(), rejected);
  assert.deepEqual(game.state.floor, floor);
  assert.deepEqual(game.state.sessions, sessions);
  assert.equal(game.reset.mock.calls.length, 0);
  game.host.send({ type: "rematch" });
  await settle();
  assert.equal(game.host.last()?.accepted, "rematch");
  assert.equal(game.state.sessions[game.absent.latest().owner], undefined);
  assert.ok(game.requests[1]! > game.requests[0]!, "頼むたびに番号が進む");
});

test("次の試合の返事を待つ間のホスト以外の退出は断り、参加者の席が残る", async () => {
  const gate = deferred<boolean>();
  const game = results(() => gate.promise);
  game.host.send({ type: "rematch" });
  game.guest.send({ type: "leave" });
  assert.deepEqual(game.guest.last(), rejected);
  assert.equal(game.state.sessions.blue, game.guest.token);
  gate.resolve(true);
  await settle();
  assert.equal(game.host.last()?.accepted, "rematch");
  assert.equal(game.state.sessions.blue, game.guest.token);
});

test("再戦が始まったのに返事が届かない時は、卓に聞き直して、いない人の席を空ける", async () => {
  let sent = 0;
  const game = results(
    (request) => {
      sent = request;
      return Promise.reject(new Error("reply lost"));
    },
    () => ({ phase: "playing", request: sent }),
  );
  game.host.send({ type: "rematch" });
  await settle();
  assert.equal(game.host.last()?.accepted, "rematch");
  assert.equal(game.state.sessions[game.absent.latest().owner], undefined);
});

test("再戦が始まったのに返事が届かない時は、卓に聞き直して、いない人の席を空ける(返事がない時も聞き直す)", async () => {
  let sent = 0;
  const game = results(
    (request) => {
      sent = request;
      return new Promise<never>(() => {});
    },
    () => ({ phase: "playing", request: sent }),
  );
  game.host.send({ type: "rematch" });
  await game.expire();
  assert.equal(game.host.last()?.accepted, "rematch");
  assert.equal(game.state.sessions[game.absent.latest().owner], undefined);
});

test("再戦が始まったのに返事が届かない時は、卓に聞き直して、いない人の席を空ける(聞き直せない時は、次の再戦でもう一度聞く)", async () => {
  let reachable = false;
  let started = 0;
  const game = results(
    (request) => {
      if (reachable) return true;
      started = request;
      return Promise.reject(new Error("reply lost"));
    },
    () => {
      if (!reachable) throw new Error("unavailable");
      return { phase: "finished", request: started };
    },
  );
  const sessions = { ...game.state.sessions };
  game.host.send({ type: "rematch" });
  await settle();
  assert.deepEqual(game.host.last(), rejected);
  assert.deepEqual(game.state.sessions, sessions);
  reachable = true;
  game.host.send({ type: "rematch" });
  await settle();
  assert.equal(game.host.last()?.accepted, "rematch");
  assert.equal(game.state.sessions[game.absent.latest().owner], undefined);
  assert.ok(game.requests[1]! > game.requests[0]!, "前の試合と取り違えないように、番号を進める");
});

test("再戦が始まったのに返事が届かない時は、卓に聞き直して、いない人の席を空ける(卓の番号が古ければ、失敗として席を変えない)", async () => {
  const game = results(
    () => Promise.reject(new Error("unavailable")),
    () => ({ phase: "playing", request: 0 }),
  );
  const sessions = { ...game.state.sessions };
  game.host.send({ type: "rematch" });
  await settle();
  assert.deepEqual(game.host.last(), rejected);
  assert.deepEqual(game.state.sessions, sessions);
});

test("再戦が始まったのに返事が届かない時は、卓に聞き直して、いない人の席を空ける(聞き直しに3秒返事がなければ、席を変えない)", async () => {
  let reachable = false;
  const game = results(
    () => (reachable ? true : Promise.reject(new Error("reply lost"))),
    () => (reachable ? { phase: "finished" } : new Promise<never>(() => {})),
  );
  const sessions = { ...game.state.sessions };
  game.host.send({ type: "rematch" });
  await settle();
  assert.equal(game.host.last()?.type, "state", "聞き直しを待つ間は、まだ断らない");
  await game.expire();
  assert.deepEqual(game.host.last(), rejected);
  assert.deepEqual(game.state.sessions, sessions);
  reachable = true;
  game.host.send({ type: "rematch" });
  await settle();
  assert.equal(game.host.last()?.accepted, "rematch");
});
