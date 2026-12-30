import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createDevDedicatedRooms } from "../../server/dev/dedicated-rooms.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { GrandSevenReply } from "../../shared/games/grand-seven/protocol.ts";
import type { RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { fakeClock } from "./helpers/grand-seven.ts";

test("ホストが入室を開始し、各参加者の準備完了後にゲーム状態へ遷移する", () => {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  state.npcs = { blue: { number: 1, preference: "random" } };
  const room = createRoom(state);
  room.bindRoundDriver({ after: () => () => {}, playRound() {} });
  function connect(token?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const send = (
      value: Omit<Extract<RoomRequest, { type: "place" }>, "roundId"> | Record<string, unknown>,
    ) => connection.receive(JSON.stringify({ ...value, roundId: state.round.id }));
    send({ type: "join", token });
    return { messages, send };
  }
  const host = connect(hostToken);
  const guest = connect();
  guest.send({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  assert.equal(state.floor.phase, "floor");
  host.send({ type: "enterGame", gameId: "splender-roulette", transitionId: 1 });
  assert.equal(state.floor.status, "idle");
  host.send({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  assert.deepEqual(state.floor.required.length, 2);
  assert.equal(state.room?.phase, "waiting");
  host.send({ type: "gameReady", transitionId: 1 });
  assert.equal(state.floor.phase, "transitioning");
  guest.send({ type: "gameReady", transitionId: 1 });
  assert.equal(state.floor.phase, "game");
  assert.equal(state.floor.status, "ready");
  assert.equal(state.room?.phase, "waiting");
  host.send({ type: "returnToFloor", transitionId: 1 });
  assert.equal(state.floor.phase, "floor");
  assert.equal(state.floor.status, "idle");
  assert.deepEqual(state.room?.settings, DEFAULT_GAME_SETTINGS);
  assert.equal(state.npcs, undefined);
});

test("SPLENDER入室は共通席をseedし、完了時に共通roomへ戻す", async () => {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  let seed:
    | import("../../shared/games/splender-roulette/splender-roulette.ts").SplenderRoomSeed
    | null = null;
  let reset = false;
  const room = createRoom(state, undefined, {
    casinoGames: {
      "splender-roulette": {
        start(value) {
          seed = value;
        },
        canReturn: () => true,
        reset() {
          reset = true;
        },
      },
    },
  });
  room.bindRoundDriver({ after: () => () => {}, playRound() {} });
  function connect(token?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const send = (value: Record<string, unknown>) =>
      connection.receive(JSON.stringify({ ...value, roundId: state.round.id }));
    send({ type: "join", token });
    return { messages, send };
  }
  const host = connect(hostToken);
  host.send({ type: "enterGame", gameId: "splender-roulette", transitionId: 1 });
  await Promise.resolve();
  assert.equal(state.floor.phase, "transitioning");
  assert.equal(seed, null);
  host.send({ type: "gameReady", transitionId: 1 });
  const guest = connect();
  assert.equal(state.floor.phase, "game");
  guest.send({ type: "gameReady", transitionId: 1 });
  assert.equal(state.floor.phase, "game");
  guest.send({ type: "startSelectedGame", gameId: "splender-roulette" });
  assert.equal(guest.messages.at(-1)?.type, "error");
  host.send({ type: "startSelectedGame", gameId: "roulette" });
  assert.equal(host.messages.at(-1)?.type, "error");
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "splender-roulette",
    settings: {
      initialCoins: 50000,
      target: 20,
      actionSeconds: 30,
      betSeconds: 60,
      npcPreferences: [],
    },
  });
  host.send({ type: "startSelectedGame", gameId: "splender-roulette" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.floor.started, true);
  const startedSeed = seed as
    | import("../../shared/games/splender-roulette/splender-roulette.ts").SplenderRoomSeed
    | null;
  assert.equal(startedSeed?.host, "red");
  assert.equal(startedSeed?.settings.initialCoins, 50000);
  assert.deepEqual(
    startedSeed?.members.map(({ id }) => id),
    ["red", "blue"],
  );
  host.send({ type: "returnToFloor", transitionId: 1 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reset, true);
  assert.equal(state.floor.phase, "floor");
  assert.equal(state.floor.targetGameId, null);
});

test("試合開始準備中に共通ルームが閉じた場合は開始を取り消す", async () => {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  let finishInitialization!: () => void;
  let cleaned = false;
  const room = createRoom(state, undefined, {
    casinoGames: {
      "splender-roulette": {
        start: () =>
          new Promise<void>((resolve) => {
            finishInitialization = resolve;
          }),
        canReturn: () => true,
        reset() {
          cleaned = true;
        },
      },
    },
  });
  const connection = room.connect(() => {});
  connection.receive(JSON.stringify({ type: "join", token: hostToken }));
  const guest = room.connect(() => {});
  guest.receive(JSON.stringify({ type: "join" }));
  connection.receive(
    JSON.stringify({
      type: "enterGame",
      gameId: "splender-roulette",
      transitionId: 1,
      roundId: state.round.id,
    }),
  );
  connection.receive(
    JSON.stringify({ type: "gameReady", transitionId: 1, roundId: state.round.id }),
  );
  guest.receive(JSON.stringify({ type: "gameReady", transitionId: 1, roundId: state.round.id }));
  connection.receive(
    JSON.stringify({
      type: "startSelectedGame",
      gameId: "splender-roulette",
      roundId: state.round.id,
    }),
  );
  await Promise.resolve();
  connection.receive(JSON.stringify({ type: "leave", roundId: state.round.id }));
  finishInitialization();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cleaned, true);
});

test("結果画面からのフロア帰還は既定設定とNPC初期状態へ戻す", () => {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  const room = createRoom(state);
  function hostRequest(value: Record<string, unknown>) {
    const connection = room.connect(() => {});
    connection.receive(JSON.stringify({ type: "join", token: hostToken }));
    connection.receive(JSON.stringify({ ...value, roundId: state.round.id }));
  }
  state.room = {
    phase: "finished",
    settings: { ...DEFAULT_GAME_SETTINGS, values: { ...DEFAULT_GAME_SETTINGS.values } },
  };
  state.round = { id: state.round.id, phase: "finished" };
  state.floor = { ...state.floor, phase: "game", targetGameId: "roulette", status: "ready" };
  state.npcs = { blue: { number: 1, preference: "aggressive" } };
  hostRequest({ type: "returnToFloor", transitionId: state.floor.transitionId });
  assert.equal(state.room?.phase, "waiting");
  assert.deepEqual(state.room?.settings, DEFAULT_GAME_SETTINGS);
  assert.equal(state.npcs, undefined);
  assert.deepEqual(state.round, { id: 2, phase: "open" });
});

test("地図からGRAND SEVENに入室してホストが開始すると、専用の部屋で人とNPCの試合が始まる", async () => {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  const dedicated = createDevDedicatedRooms(fakeClock());
  const room = createRoom(state, undefined, { casinoGames: dedicated.bindings("ABC123") });
  room.bindRoundDriver({ after: () => () => {}, playRound() {} });
  function connect(token?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const send = (value: Record<string, unknown>) =>
      connection.receive(JSON.stringify({ ...value, roundId: state.round.id }));
    send({ type: "join", token });
    const joined = messages.find((message) => message.type === "joined");
    assert.ok(joined?.type === "joined");
    return { send, token: joined.token, owner: joined.state.owner };
  }
  const host = connect(hostToken);
  const guest = connect();
  assert.notEqual(host.owner, guest.owner);

  host.send({ type: "enterGame", gameId: "grand-seven", transitionId: 1 });
  assert.equal(state.floor.phase, "transitioning", "入室が始まらない");
  host.send({ type: "gameReady", transitionId: 1 });
  guest.send({ type: "gameReady", transitionId: 1 });
  assert.equal(state.floor.phase, "game");
  host.send({ type: "addNpc" });
  const settings = { initialChips: 10_000, rounds: 5, turnSeconds: 45 };
  host.send({ type: "updateSelectedGameSettings", gameId: "grand-seven", settings });
  host.send({ type: "startSelectedGame", gameId: "grand-seven" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.floor.started, true);

  // 共通の部屋の参加者は、同じ合言葉で専用の部屋の試合に入れる。
  const match = dedicated.find("grand-seven", "ABC123");
  assert.ok(match, "専用の部屋がない");
  for (const { token, owner } of [host, guest]) {
    const replies: GrandSevenReply[] = [];
    match
      .connect((reply) => replies.push(reply as GrandSevenReply))
      .receive(JSON.stringify({ type: "join", name: "参加者", token }));
    const reply = replies.find((entry) => entry.type === "state");
    assert.ok(reply?.type === "state", "試合の状態が届かない");
    assert.equal(reply.state.me, owner);
    assert.deepEqual(reply.state.settings, settings);
    assert.equal(reply.state.round, 1);
    assert.equal(reply.state.players.length, 3);
    assert.equal(reply.state.players.filter(({ npc }) => npc).length, 1);
  }
  dedicated.dispose();
});
