/**
 * 共通の部屋にある ROULETTE の命令、切断、退出、状態の組み立てを守るテスト(#244)。
 */
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  rouletteRoom,
  waitingRouletteState,
  type RouletteTestRoom,
  type RouletteTestState as RoomState,
} from "./helpers/roulette-room.ts";
import type { RoundDriver } from "../../server/core/games/roulette/progress.ts";
import { createRouletteState } from "../../server/core/games/roulette/room-state.ts";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import {
  DEFAULT_GAME_SETTINGS,
  selectGameMode,
  type GameSettings,
} from "../../shared/games/roulette/settings.ts";
import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import { createPlayerRound } from "../../shared/games/common/state/player-chip-wallet.ts";
import type {
  ViewCommand as RoomCommand,
  ViewMessage as RoomMessage,
} from "./helpers/roulette-view.ts";
import type { ViewState as RoomSnapshot } from "./helpers/roulette-view.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";

const HOST = "11111111-1111-4111-8111-111111111111";
const BET = "straight:1";
const rejected = { type: "error", code: "rejected" };

const landed: WheelPhysicsState = {
  elapsed: 20,
  spinning: false,
  finished: true,
  result: 0,
  ball: { x: 0.26, y: 0.05, z: 0 },
  ballRotation: { x: 0, y: 0, z: 0, w: 1 },
  ballSpeed: 0,
  rotorAngle: 0.2,
  rotorSpeed: 0,
  localRadius: 0.26,
  relativeSpeed: 0,
};

/** 予約と回転を記録する、時間と回転の係。 */
function fakeDriver() {
  const pending = new Set<() => void>();
  const spins: number[] = [];
  let cancelled = 0;
  const driver: RoundDriver = {
    after(_delay, run) {
      const entry = () => run();
      pending.add(entry);
      return () => void pending.delete(entry);
    },
    playRound: (id) => void spins.push(id),
    cancelRound: () => void cancelled++,
    prepareBluff() {},
  };
  return { driver, pending, spins, cancelled: () => cancelled };
}

type Setup = {
  state?: RoomState;
  now?: () => number;
  random?: () => number;
  npcRandom?: () => number;
  onDelete?: () => void;
  save?: (state: RoomState) => void;
  /** false なら、部屋を作った時には係をつながない。 */
  bound?: boolean;
};

function setup({ state = waitingRouletteState(HOST), bound = true, ...options }: Setup = {}) {
  const clock = fakeDriver();
  const game = rouletteRoom({
    state,
    now: () => 100,
    random: () => 0,
    npcRandom: () => 0.2,
    ...(bound && { driver: clock.driver }),
    ...options,
  });
  return { state, game, ...clock, connect: (token?: string) => player(game, token) };
}

function player(game: RouletteTestRoom, token?: string) {
  const { messages, send, request, disconnect } = game.connect(token);
  const joined = messages[0];
  assert.equal(joined?.type, "joined");
  const snapshot = (): RoomSnapshot => {
    const delivered = [...messages]
      .reverse()
      .find((message) => message.type === "state" || message.type === "joined");
    assert.ok(delivered);
    return delivered.state;
  };
  return {
    messages,
    send,
    request,
    disconnect,
    snapshot,
    owner: joined.state.owner,
    token: joined.token,
    last: (): RoomMessage | undefined => messages.at(-1),
    leave: () => request({ type: "leave" }),
  };
}

const mode = (
  selected: typeof SIMPLE | typeof PRACTICE | typeof BLUFF | typeof DEATHMATCH,
): RoomCommand => ({
  type: "updateSelectedGameSettings",
  gameId: "roulette",
  settings: selectGameMode(undefined, selected),
});

/** 回転の結果が出て、精算を始めた状態にする。 */
function settle({ state, game }: ReturnType<typeof setup>) {
  state.round = { id: state.round.id, phase: "result", number: 0 };
  state.wheel = landed;
  game.room.beginSettlement();
}

function eliminate(state: RoomState, ...owners: ChipOwner[]) {
  const players = { ...state.deathmatch!.players };
  for (const owner of owners) players[owner] = { ...players[owner]!, eliminated: true };
  state.deathmatch = { ...state.deathmatch!, players };
}

function finish(state: RoomState) {
  state.room = { ...state.room!, phase: "finished" };
  state.round = { id: state.round.id, phase: "finished" };
}

test("開始の時に渡した乱数で、NPCの性格が決まる", () => {
  const draw = (value: number) => {
    const game = setup({ npcRandom: () => value });
    const host = game.connect(HOST);
    host.send(mode(SIMPLE));
    host.send({ type: "addNpc" });
    host.send({ type: "startGame" });
    return Object.values(game.state.npcs!)[0]!.personality;
  };
  assert.equal(draw(0), draw(0));
  assert.notEqual(draw(0), draw(0.999));
});

test("締め切りの自動BETの先は、渡した乱数で決まる", () => {
  const autoBet = (value: number) => {
    let time = 100;
    const game = setup({ now: () => time, random: () => value });
    const host = game.connect(HOST);
    game.connect();
    host.send(mode(DEATHMATCH));
    host.send({ type: "startGame" });
    time = game.state.deathmatch!.endsAt!;
    game.game.room.expireBetting(game.state.round.id);
    assert.equal(game.state.round.phase, "closed");
    return game.state.ledger.bets.find((chip) => chip.owner === host.owner)!.betId;
  };
  assert.equal(autoBet(0), autoBet(0));
  assert.notEqual(autoBet(0), autoBet(0.999));
});

test("命令の受け付けの印は、命令した人にだけ届く", () => {
  const { connect } = setup();
  const host = connect(HOST);
  const guest = connect();
  host.send(mode(SIMPLE));
  const accepted = (entry: typeof host) => {
    const message = entry.last();
    assert.equal(message?.type, "state");
    return message.accepted;
  };
  assert.equal(accepted(host), "updateSelectedGameSettings");
  assert.equal(accepted(guest), undefined);
});

test("練習を終了すると、回転を取り消し、選んだホイールを残す", () => {
  const game = setup();
  const host = game.connect(HOST);
  game.connect();
  const practice = selectGameMode(undefined, PRACTICE);
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings: { ...practice, variant: "american" },
  });
  host.send({ type: "startGame" });
  const before = game.cancelled();
  host.send({ type: "abortMatch" } as unknown as RoomCommand);
  assert.ok(!game.state.floor.started);
  assert.equal((game.state.floor.settings as GameSettings | undefined)?.variant, "american");
  assert.ok(game.cancelled() > before);
});

test("練習でない試合は、練習の終了で終わらせられない", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  connect();
  host.send(mode(SIMPLE));
  host.send({ type: "startGame" });
  host.send({ type: "abortMatch" } as unknown as RoomCommand);
  assert.deepEqual(host.last(), rejected);
  assert.equal(state.room?.phase, "playing");
});

test("ゲーム画面に入っていない部屋では、設定へ戻る操作を断る", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  connect();
  host.send(mode(SIMPLE));
  host.send({ type: "startGame" });
  finish(state);
  host.send({ type: "returnToSettings" });
  assert.deepEqual(host.last(), rejected);
  assert.equal(state.room?.phase, "finished");
});

test("古い回の番号では、待機や設定に戻れず、開始もできない", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  connect();
  host.send(mode(SIMPLE));
  host.request({ type: "startGame", roundId: state.round.id - 1 });
  assert.deepEqual(host.last(), rejected);
  assert.equal(state.room?.phase, "waiting");
  host.send({ type: "startGame" });
  state.floor = { ...state.floor, phase: "game", targetGameId: "roulette", status: "ready" };
  finish(state);
  for (const type of ["returnToWaiting", "returnToSettings"] as const) {
    host.request({ type, roundId: state.round.id - 1 });
    assert.deepEqual(host.last(), rejected);
    assert.equal(state.room?.phase, "finished");
  }
});

test("順位戦の結果画面で最後の1人が抜けると、部屋を閉じる", () => {
  let deleted = 0;
  const { connect, state } = setup({ onDelete: () => deleted++ });
  const host = connect(HOST);
  const guest = connect();
  host.send(mode(SIMPLE));
  host.send({ type: "startGame" });
  finish(state);
  guest.leave();
  assert.equal(deleted, 0);
  host.leave();
  assert.equal(deleted, 1);
});

test("部屋を閉じると、NPCと締め切りの予約が残らない", () => {
  const { connect, pending } = setup();
  const host = connect(HOST);
  host.send(mode(DEATHMATCH));
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  assert.ok(pending.size > 0);
  host.leave();
  assert.equal(pending.size, 0);
});

test("精算中に、演出が終わっていない最後の人が退出すると、次の回へ進む", () => {
  const game = setup();
  const host = game.connect(HOST);
  const guest = game.connect();
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  settle(game);
  const roundId = game.state.round.id;
  host.send({ type: "settlementDone" } as unknown as RoomCommand);
  assert.equal(game.state.round.id, roundId);
  guest.leave();
  assert.equal(game.state.round.id, roundId + 1);
});

test("観戦だけになった精算中に、演出が終わっていない人が退出すると、精算が終わる", () => {
  const game = setup();
  const host = game.connect(HOST);
  const guest = game.connect();
  host.send(mode(DEATHMATCH));
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  eliminate(game.state, host.owner, guest.owner);
  settle(game);
  assert.equal(game.state.round.phase, "settling");
  guest.send({ type: "settlementDone" } as unknown as RoomCommand);
  assert.equal(game.state.round.phase, "settling");
  host.leave();
  assert.notEqual(game.state.round.phase, "settling");
  assert.equal(guest.snapshot().host, guest.owner);
  assert.equal(guest.snapshot().role, "host");
});

test("精算中に、演出が終わっていない最後の人が入り直すと、次の回へ進む", () => {
  const game = setup();
  const host = game.connect(HOST);
  const guest = game.connect();
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  settle(game);
  const roundId = game.state.round.id;
  host.send({ type: "settlementDone" } as unknown as RoomCommand);
  game.connect(guest.token);
  assert.equal(game.state.round.id, roundId + 1);
});

test("招待制でない卓では、退出の操作を断る", () => {
  const { connect, state } = setup({
    state: createRouletteState() as unknown as RoomState,
  });
  const guest = connect();
  guest.leave();
  assert.deepEqual(guest.last(), rejected);
  assert.ok(state.sessions[guest.owner]);
});

test("招待制でない卓では、入った席を保存し、何もしていない人が切れると席を空けて保存する", () => {
  let saved: RoomState["sessions"] = {};
  const { connect } = setup({
    state: createRouletteState() as unknown as RoomState,
    save: (state) => (saved = structuredClone(state.sessions)),
  });
  const guest = connect();
  assert.deepEqual(saved, { [guest.owner]: guest.token });
  guest.disconnect();
  assert.deepEqual(saved, {});
});

test("招待制でない卓では、BETを置いた人が切れても席を残す", () => {
  const { connect, state } = setup({
    state: createRouletteState() as unknown as RoomState,
  });
  const guest = connect();
  guest.send({ type: "place", betId: BET, values: [100] });
  guest.disconnect();
  assert.equal(state.sessions[guest.owner], guest.token);
});

test("保存した試合の部屋に係がつながると、締め切りの予約が入り、係が外れると取り消す", () => {
  const first = setup();
  const host = first.connect(HOST);
  first.connect();
  host.send(mode(DEATHMATCH));
  host.send({ type: "startGame" });

  const restored = setup({ state: structuredClone(first.state), bound: false });
  const next = fakeDriver();
  const unbind = restored.game.room.bindRoundDriver(next.driver);
  assert.equal(next.pending.size, 1);
  unbind();
  assert.equal(next.pending.size, 0);
});

test("係が外れた後は、全員が確定しても回転を頼まない", () => {
  const game = setup({ bound: false });
  const unbind = game.game.room.bindRoundDriver(game.driver);
  const host = game.connect(HOST);
  const guest = game.connect();
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  unbind();
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  assert.equal(game.state.round.phase, "open");
  assert.deepEqual(game.spins, []);
});

test("係を付け替えた後に古い係を外しても、新しい係が回転する", () => {
  const game = setup({ bound: false });
  const unbindOld = game.game.room.bindRoundDriver(fakeDriver().driver);
  game.game.room.bindRoundDriver(game.driver);
  unbindOld();
  const host = game.connect(HOST);
  const guest = game.connect();
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  assert.deepEqual(game.spins, [game.state.round.id]);
});

test("練習中は、新しい人が入れない", () => {
  const { connect, game } = setup();
  const host = connect(HOST);
  connect();
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  assert.deepEqual(game.connect().messages, [{ type: "error", code: "full" }]);
});

test("待機中に人が入ると、先にいた人にも参加者が届く", () => {
  const { connect } = setup();
  const host = connect(HOST);
  const guest = connect();
  assert.deepEqual(host.snapshot().players, [host.owner, guest.owner]);
});

test("試合中は、地図からゲームに入れず、フロアにも戻れない", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  connect();
  host.send(mode(SIMPLE));
  host.send({ type: "startGame" });
  host.send({ type: "enterGame", gameId: "roulette", transitionId: state.floor.transitionId + 1 });
  assert.deepEqual(host.last(), rejected);
  assert.equal(state.floor.phase, "floor");

  state.floor = { ...state.floor, phase: "game", targetGameId: "roulette", status: "ready" };
  host.send({ type: "returnToFloor", transitionId: state.floor.transitionId });
  assert.deepEqual(host.last(), rejected);
  assert.equal(state.room?.phase, "playing");
});

test("試合を終えてからフロアへ戻ると、ルール設定は既定に戻り、移動の番号が進む", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  connect();
  const simple = selectGameMode(undefined, SIMPLE);
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    settings: { ...simple, variant: "american" },
  });
  host.send({ type: "startGame" });
  assert.equal(state.room?.phase, "playing");
  finish(state);
  state.floor = { ...state.floor, phase: "game", targetGameId: "roulette", status: "ready" };
  const transitionId = state.floor.transitionId;
  host.send({ type: "returnToFloor", transitionId });
  assert.equal(state.floor.phase, "floor");
  assert.equal(state.floor.transitionId, transitionId + 1);
  assert.deepEqual(state.floor.settings, DEFAULT_GAME_SETTINGS);
});

test("試合中のゲストは、手持ちが開始前の共有卓と同じでも、切れた後に席が残る", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  const guest = connect();
  host.send(mode(DEATHMATCH));
  host.send({ type: "startGame" });
  state.ledger = {
    ...state.ledger,
    wallets: { ...state.ledger.wallets, [guest.owner]: createPlayerRound().wallets[guest.owner] },
  };
  guest.disconnect();
  assert.equal(state.sessions[guest.owner], guest.token);
});

test("練習を選ぶとNPCがいなくなり、練習の間はNPCを追加できない", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  host.send({ type: "addNpc" });
  assert.ok(state.npcs);
  host.send(mode(PRACTICE));
  assert.equal(state.npcs, undefined);
  host.send({ type: "addNpc" });
  assert.deepEqual(host.last(), rejected);
  assert.equal(state.npcs, undefined);
});

test("回転のやり直しは、順位戦ではホストだけができる", () => {
  const { connect, state, spins } = setup();
  const host = connect(HOST);
  const guest = connect();
  host.send(mode(SIMPLE));
  host.send({ type: "startGame" });
  state.round = { id: state.round.id, phase: "retry" };
  guest.send({ type: "start" });
  assert.deepEqual(guest.last(), rejected);
  assert.equal(state.round.phase, "retry");
  host.send({ type: "start" });
  assert.deepEqual(spins, [state.round.id]);
});

test("待機中にゲストが切れると席が空き、ホストが切れても席は残る", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  const guest = connect();
  const watcher = connect();
  guest.disconnect();
  assert.equal(state.sessions[guest.owner], undefined);
  assert.deepEqual(watcher.snapshot().players, [host.owner, watcher.owner]);
  host.disconnect();
  assert.equal(state.sessions[host.owner], HOST);
  assert.equal(watcher.snapshot().host, host.owner);
});

test("参加者を募る部屋の状態には、サーバーの時刻が入る", () => {
  const { connect } = setup();
  assert.equal(connect(HOST).snapshot().serverTime, 100);
});

test("脱落した人には、BLUFFの役職を渡さない", () => {
  const { connect, state, game } = setup();
  const host = connect(HOST);
  const guest = connect();
  connect();
  host.send(mode(BLUFF));
  host.send({ type: "startGame" });
  game.room.acceptBluffSpin(state.round.id, { seed: 1, pocket: 1 });
  assert.ok(guest.snapshot().bluff && "role" in guest.snapshot().bluff!);
  eliminate(state, guest.owner);
  const again = connect(guest.token);
  assert.equal(again.snapshot().bluff?.stage, "role");
  assert.ok(!("role" in again.snapshot().bluff!));
});

test("BLUFFの試合の後に待機へ戻ると、BLUFFの状態が残らない", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  connect();
  connect();
  host.send(mode(BLUFF));
  host.send({ type: "startGame" });
  finish(state);
  host.send({ type: "returnToWaiting" });
  assert.equal(state.bluff, undefined);
  assert.equal(host.snapshot().bluff, undefined);
});

test("精算中の手持ちの一覧には、BETを置いた後で切れた人も含まれる", () => {
  const game = setup();
  const host = game.connect(HOST);
  const guest = game.connect();
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  guest.send({ type: "place", betId: BET, values: [100] });
  guest.disconnect();
  settle(game);
  assert.equal(host.snapshot().round.phase, "settling");
  assert.ok(guest.owner in host.snapshot().holdings!);
});

test("精算中の手持ちの一覧には、BETを置いていない人も含まれる", () => {
  const game = setup();
  const host = game.connect(HOST);
  const guest = game.connect();
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  guest.send({ type: "place", betId: BET, values: [100] });
  settle(game);
  assert.equal(host.snapshot().round.phase, "settling");
  assert.ok(host.owner in host.snapshot().holdings!);
});

test("待機に戻る操作と練習の終了は、受け付けた印が命令した人に届く", () => {
  const { connect, state } = setup();
  const host = connect(HOST);
  connect();
  const accepted = () => {
    const message = host.last();
    assert.equal(message?.type, "state");
    return message.accepted;
  };
  host.send(mode(PRACTICE));
  host.send({ type: "startGame" });
  host.send({ type: "abortMatch" } as unknown as RoomCommand);
  assert.equal(accepted(), "abortMatch");
  host.send(mode(SIMPLE));
  host.send({ type: "startGame" });
  finish(state);
  host.send({ type: "returnToWaiting" });
  assert.equal(accepted(), "returnToWaiting");
});
