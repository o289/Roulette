// @vitest-environment jsdom
// ROULETTE の画面の、卓から届くホイールのコマ、枚数の上限、段階の表示(#247)。
// 期待値は、共通の接続で受けていた時の use-room-session、room-feedback、room-client のテストと同じ。
import assert from "node:assert/strict";
import { act, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { connectDedicatedRoom } from "../../src/network/dedicated-room-client.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { commonState, fakeTableConnector, tableState } from "./helpers/fake-roulette-table.ts";
import { feedback, openRoom } from "./helpers/open-room.tsx";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useScreenTest();
beforeEach(() => tableScene.reset());

async function openTable(changes: Record<string, unknown> = {}) {
  const table = fakeTableConnector();
  const room = await openRoom({ connectDedicated: table.connect });
  await room.state(commonState(true));
  await table.open(tableState(changes));
  return { room, table };
}

const scene = () => tableScene.instances.at(-1)!;

test("卓の状態を受けると、そのホイールのコマを3Dの卓に出す", async () => {
  const frame = { finished: true };
  await openTable({ wheel: frame });
  assert.deepEqual(scene().wheelFlow.show.mock.calls.at(-1), [frame]);
});

test("ホイールのコマは3Dの卓へ配り、着地したコマだけを、同じ回の卓の状態に入れる", async () => {
  const spinning = { id: 2, phase: "spinning" };
  const { table } = await openTable({ practice: undefined, round: spinning });
  await table.receive({ type: "wheel", roundId: 2, frame: { finished: false } });
  assert.deepEqual(scene().wheelFlow.receive.mock.calls.at(-1), [{ finished: false }]);
  assert.match(feedback(), /回転中$/);
  await table.receive({ type: "wheel", roundId: 1, frame: { finished: true } });
  assert.match(feedback(), /回転中$/);
  await table.receive({ type: "wheel", roundId: 2, frame: { finished: true } });
  assert.match(feedback(), /着地済み・結果待ち$/);
});

test("チップの上限の知らせは、卓の返事が来たら消す", async () => {
  const { table } = await openTable();
  const notice = () => document.querySelector(".integrated-controls")!.textContent!;
  await table.receive({ type: "error", code: "chip_limit" });
  assert.match(notice(), /上限|枚まで/);
  assert.doesNotMatch(feedback(), /操作を反映できませんでした/);
  await table.receive({ type: "state", state: tableState() });
  assert.match(notice(), /上限|枚まで/);
  await table.receive({ type: "state", state: tableState(), accepted: "place" });
  assert.doesNotMatch(notice(), /上限に|枚まで置けます/);
});

test("チップの上限の知らせが返ると、返事を待つのをやめる", async () => {
  const { table } = await openTable();
  const add = () => screen.getByRole<HTMLButtonElement>("button", { name: "100のコインを追加" });
  await act(async () => screen.getByRole("button", { name: "BETを確定" }).click());
  assert.equal(add().disabled, true);
  await table.receive({ type: "error", code: "chip_limit" });
  assert.equal(add().disabled, false);
});

test("卓が断った命令は、操作を反映できなかったと出す", async () => {
  const { table } = await openTable();
  await table.receive({ type: "error", code: "rejected" });
  assert.match(feedback(), /操作を反映できませんでした/);
});

test("試合中は、ラウンド番号と段階の名前を出す", async () => {
  const over = { roundNumber: 1, minimumBet: 100, nextMinimumBet: 200, endsAt: null, players: {} };
  // 段階ごとに、画面が必要とする状態。
  const phases: [string, string, Record<string, unknown>?][] = [
    ["bluffPreparing", "回転を準備中"],
    ["bluffRole", "役職通知"],
    ["bluffDiscussion", "推理フェーズ", { number: 17 }],
    ["bluffVoting", "投票受付中", { number: 17 }],
    ["bluffVotes", "投票結果", { number: 17 }],
    ["bluffIdentity", "正体発表", { number: 17 }],
    ["open", "BET受付中"],
    ["closed", "BET締切"],
    ["spinning", "回転中"],
    ["result", "結果発表", { number: 17 }],
    ["settling", "精算中", { number: 17 }],
    ["elimination", "脱落発表", { number: 17 }],
    ["presentation", "順位発表", { number: 17 }],
    ["retry", "回転をやり直せます"],
    ["finished", "ゲーム終了"],
  ];
  const { table } = await openTable();
  const show = (changes: Record<string, unknown>) =>
    table.receive({ type: "state", state: tableState({ practice: undefined, ...changes }) });
  Element.prototype.animate = () =>
    ({ finished: new Promise(() => {}), cancel() {} }) as unknown as Animation;
  const prefix = "卓 ABC123 · 接続済み · Player 1";
  for (const [phase, name, extra] of phases) {
    await show({ round: { id: 7, phase, ...extra } });
    // 当選番号がある段階は、画面の続きに番号が付く。
    const number = extra ? " · 当選 17" : "";
    assert.equal(feedback(), `${prefix} · ラウンド 7 · ${name}${number}`);
  }
  await show({ round: { id: 7, phase: "spinning" }, wheel: { finished: true } });
  assert.ok(feedback().endsWith("着地済み・結果待ち"));
  await show({ deathmatch: { ...over, roundNumber: 3, result: null } });
  assert.match(feedback(), /ラウンド 3 ·/);
  await show({ practice: { confirmed: [], roundNumber: 4, playerCount: 2 } });
  assert.match(feedback(), /ラウンド 4 · /);
});

const SPINNING = { practice: undefined, round: { id: 2, phase: "spinning" } };

/**
 * 3Dの卓の準備が終わらないまま試合の画面を開く。`recreate` で準備を失敗にすると、画面は3Dの卓を1回作り直す。
 * 卓の接続と状態は、そのまま。
 */
async function openWithSlowScene() {
  tableScene.holdReady = true;
  const opened = await openTable(SPINNING);
  const before = tableScene.instances.length;
  return {
    ...opened,
    async recreate() {
      await act(async () => tableScene.failHeld());
      assert.equal(tableScene.instances.length, before + 1, "3Dの卓を作り直していない");
    },
  };
}

test("直前のホイールのコマがある時に3Dの卓を作ると、そのコマを出す(途中のコマを受けた後)", async () => {
  const game = await openWithSlowScene();
  const frame = { finished: false, elapsed: 1 };
  await game.table.receive({ type: "wheel", roundId: 2, frame });
  await game.recreate();
  assert.deepEqual(scene().wheelFlow.show.mock.calls.at(-1), [frame]);
});

test("後から受け取り始めた画面にも、最新のホイールのコマが渡る", async () => {
  const game = await openWithSlowScene();
  await game.table.receive({ type: "wheel", roundId: 2, frame: { finished: false, elapsed: 1 } });
  const latest = { finished: false, elapsed: 2 };
  await game.table.receive({ type: "wheel", roundId: 2, frame: latest });
  await game.recreate();
  assert.deepEqual(scene().wheelFlow.show.mock.calls.at(-1), [latest]);
  // 受け取り中の画面へは、コマがその場で渡る。
  const live = { finished: false, elapsed: 3 };
  await game.table.receive({ type: "wheel", roundId: 2, frame: live });
  assert.deepEqual(scene().wheelFlow.receive.mock.calls.at(-1), [live]);
});

test("ホイールのコマがない卓の状態を受けた後に3Dの卓を作ると、前のコマは出さない", async () => {
  const game = await openWithSlowScene();
  await game.table.receive({ type: "wheel", roundId: 2, frame: { finished: false } });
  await game.table.receive({ type: "state", state: tableState(SPINNING) });
  await game.recreate();
  assert.equal(scene().wheelFlow.show.mock.calls.length, 0);
});

class FakeSocket {
  static readonly OPEN = 1;
  static made: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: unknown[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor() {
    FakeSocket.made.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

/** 卓の接続を開き、参加の返事まで受ける。 */
function openSocket() {
  FakeSocket.made = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  const connection = connectDedicatedRoom<{ type: string }>({
    gameId: "roulette",
    roomId: "ROOM42",
    name: "参加者",
    token: "secret",
    onMessage: () => {},
    onRetry: () => {},
    replyTimeoutMs: 8_000,
  });
  const socket = FakeSocket.made[0]!;
  socket.onopen!();
  socket.receive({ type: "joined", token: "secret" });
  return { connection, socket };
}

test("卓の返事を待っている間は次の命令を送らず、精算の完了は送れる", async () => {
  vi.useFakeTimers();
  try {
    const { connection, socket } = openSocket();
    assert.equal(connection.send({ type: "start", roundId: 1 }), true);
    assert.equal(connection.send({ type: "undo", roundId: 1 }), false);
    assert.equal(connection.post({ type: "settlementDone", roundId: 1 }), true);
    socket.receive({ type: "state", state: { serverTime: 0 }, accepted: "start" });
    assert.equal(connection.send({ type: "undo", roundId: 1 }), true);
    assert.deepEqual(socket.sent.slice(1), [
      { type: "start", roundId: 1 },
      { type: "settlementDone", roundId: 1 },
      { type: "undo", roundId: 1 },
    ]);
    connection.close();
  } finally {
    vi.useRealTimers();
  }
});

test("卓の接続が切れている間は何も送らず、つなぎ直した後は新しい接続へ送る", async () => {
  vi.useFakeTimers();
  try {
    const { connection, socket } = openSocket();
    await act(async () => socket.close());
    assert.equal(connection.send({ type: "start", roundId: 1 }), false);
    assert.equal(connection.post({ type: "settlementDone", roundId: 1 }), false);
    assert.equal(socket.sent.length, 1);
    await vi.advanceTimersByTimeAsync(1_000);
    const next = FakeSocket.made[1]!;
    next.onopen!();
    next.receive({ type: "joined", token: "secret" });
    assert.equal(connection.post({ type: "settlementDone", roundId: 1 }), true);
    assert.deepEqual(next.sent.at(-1), { type: "settlementDone", roundId: 1 });
    connection.close();
  } finally {
    vi.useRealTimers();
  }
});

test("試合の結果の画面は、卓の接続が切れても残る", async () => {
  const finished = {
    practice: undefined,
    round: { id: 2, phase: "finished", number: 17 },
    deathmatch: {
      roundNumber: 1,
      minimumBet: 100,
      nextMinimumBet: 200,
      endsAt: null,
      players: {},
      result: { kind: "draw", winners: ["red", "blue"] },
      finishedAt: Date.now(),
    },
  };
  const { table } = await openTable(finished);
  assert.ok(screen.getByRole("region", { name: "最終結果" }));
  await table.drop();
  assert.ok(screen.getByRole("region", { name: "最終結果" }));
});
