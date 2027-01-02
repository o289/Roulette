// @vitest-environment jsdom
// ROULETTE の画面が部屋の状態を読み、命令を送る動きを守るテスト(#245)。
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { TARGET_RACE } from "../../shared/games/roulette/modes/target-race.ts";
import { DEFAULT_GAME_SETTINGS, selectGameMode } from "../../shared/games/roulette/settings.ts";
import { MATCH_RESULTS_MS, RESULT_REVEAL_MS } from "../../shared/round-timing.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import { RouletteGame } from "../../src/games/roulette/roulette-game.tsx";
import type { RoomSession } from "../../src/game/use-room-session.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useScreenTest();

beforeEach(() => {
  tableScene.reset();
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  document.elementFromPoint = () => null;
  setHidden(false);
});

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
}

const PLAYER = {
  confirmed: false,
  eliminated: false,
  assets: 1000,
  totalBet: 0,
  stake: 0,
  autoBet: 0,
};

function match(changes: Record<string, unknown> = {}, player: Record<string, unknown> = {}) {
  return {
    roundNumber: 1,
    minimumBet: 100,
    nextMinimumBet: 200,
    endsAt: null,
    players: { red: { ...PLAYER, ...player }, blue: PLAYER },
    result: null,
    ...changes,
  };
}

const ranked = (changes: Record<string, unknown> = {}) => ({
  roundLimit: 10,
  initialFunds: 1000,
  settledRounds: 0,
  standings: [
    { owner: "red", rank: 1, assets: 1000, totalBet: 0, eliminated: false },
    { owner: "blue", rank: 2, assets: 900, totalBet: 0, eliminated: false },
  ],
  ...changes,
});

function roomState(changes: Record<string, unknown> = {}): RoomSnapshot {
  return {
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    owner: "red",
    held: { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 },
    role: "host",
    players: ["red", "blue"],
    room: { phase: "playing", settings: DEFAULT_GAME_SETTINGS },
    ...changes,
  } as unknown as RoomSnapshot;
}

const bet = (owner = "red") => ({
  id: `c-${owner}`,
  batchId: `b-${owner}`,
  owner,
  betId: "straight:17",
  amount: 100,
});

const practice = (confirmed: string[] = []) => ({ confirmed, roundNumber: 1, playerCount: 2 });

const inGame = { phase: "game", targetGameId: "roulette", transitionId: 1 };

/** 画面を開く。`update` で部屋の状態と、接続の状況を差し替える。 */
async function openTable(initial: RoomSnapshot | undefined, session: Record<string, unknown> = {}) {
  const send = vi.fn((_command: unknown) => true);
  const completeSettlement = vi.fn();
  const endPractice = vi.fn();
  const setRoomStatus = vi.fn();
  const fixed = {
    entry: undefined,
    roomStatus: "",
    setRoomStatus,
    roomPending: false,
    chipLimited: false,
    replaced: false,
    returnGate: { request: (run: () => boolean) => void run(), reset() {}, settle() {} },
    connection: { current: { completeSettlement, endPractice } },
    lastWheelFrame: { current: null },
    listen: () => () => {},
    send,
    saveSettings: vi.fn(),
    ...session,
  };
  const memory = {};
  const lobby = {
    roomId: "ABC123",
    renderFloor: () => null,
    onInvite() {},
    onLeave() {},
    inviteUrl: "",
    leaveError: false,
  };
  const element = (room: RoomSnapshot | undefined, changes: Record<string, unknown>) => (
    <RouletteGame
      session={{ ...fixed, ...changes, room } as unknown as RoomSession}
      lobby={lobby}
      reportScene={() => {}}
      memory={memory}
    />
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(element(initial, {}));
  });
  return {
    send,
    completeSettlement,
    endPractice,
    setRoomStatus,
    update: (room: RoomSnapshot, changes: Record<string, unknown> = {}) =>
      act(async () => view.rerender(element(room, changes))),
    scene: () => tableScene.instances.at(-1)!,
  };
}

/** 締め切りの演出は、動きの終わりを待つ。jsdom には動きがないので、終わらない動きを置く。 */
function holdAnimations() {
  Element.prototype.animate = () =>
    ({ finished: new Promise(() => {}), cancel() {} }) as unknown as Animation;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const noButton = (name: string) => !screen.queryByRole("button", { name });
const addCoin = () => button("100のコインを追加");
const board = () => screen.getByLabelText("ルーレットテーブル統合3Dシーン");
const click = (name: string) => act(async () => void fireEvent.click(button(name)));

async function dropOnBoard() {
  await act(async () => {
    fireEvent.pointerDown(board(), { pointerId: 1, isPrimary: true, button: 0 });
  });
  await act(async () => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
}

test("ホイールの区分が変わると、3Dの卓を作り直す", async () => {
  const table = await openTable(roomState());
  assert.equal(tableScene.instances.length, 1);
  await table.update(
    roomState({
      room: { phase: "playing", settings: { ...DEFAULT_GAME_SETTINGS, variant: "american" } },
    }),
  );
  assert.equal(tableScene.instances.length, 2);
});

test("入室の返事を待つ間と、フロアにいる間は、3Dの卓を作らない", async () => {
  await openTable(undefined, { entry: { roomId: "ABC123" } });
  assert.equal(tableScene.instances.length, 0);
  await openTable(roomState({ floor: { phase: "floor", transitionId: 0 } }));
  assert.equal(tableScene.instances.length, 0);
});

test("命令の返事を待つ間と、BETを確定した後は、コインを追加できない", async () => {
  const table = await openTable(roomState({ deathmatch: match() }));
  assert.equal(addCoin().disabled, false);
  await table.update(roomState({ deathmatch: match() }), { roomPending: true });
  assert.equal(addCoin().disabled, true);
  await table.update(roomState({ deathmatch: match({}, { confirmed: true }) }));
  assert.equal(addCoin().disabled, true);
});

for (const [name, changes] of [
  ["待機に戻った後", { room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS } }],
  ["脱落した後", { deathmatch: match({}, { eliminated: true }) }],
] as const)
  test(`${name}は、選んでいたコインを盤に置けない`, async () => {
    const table = await openTable(roomState());
    fireEvent.click(addCoin());
    await table.update(roomState(changes));
    await dropOnBoard();
    assert.equal(table.send.mock.calls.length, 0);
  });

test("選んだコインは、自分の席の色で3Dの卓に出し、BETを確定すると消す", async () => {
  const table = await openTable(roomState({ owner: "blue", deathmatch: match() }));
  fireEvent.click(addCoin());
  const shown = () => table.scene().showSelectedChips.mock.calls.at(-1)!.slice(0, 2);
  assert.deepEqual(shown(), ["blue", [100]]);
  await table.update(
    roomState({
      owner: "blue",
      deathmatch: match({ players: { red: PLAYER, blue: { ...PLAYER, confirmed: true } } }),
    }),
  );
  assert.deepEqual(shown(), ["blue", []]);
});

test("両替の窓は、BETの締め切りの時刻に閉じる", async () => {
  vi.useFakeTimers();
  try {
    await openTable(roomState({ deathmatch: match({ endsAt: Date.now() + 5000 }) }));
    await click("両替");
    assert.ok(screen.getByRole("dialog"));
    await act(() => vi.advanceTimersByTimeAsync(5100));
    assert.ok(!screen.queryByRole("dialog"));
  } finally {
    vi.useRealTimers();
  }
});

test("両替を開くと前の知らせを消し、両替の内容を送る。返事を待つ間は操作できない", async () => {
  const table = await openTable(roomState({ deathmatch: match() }));
  await click("両替");
  assert.deepEqual(table.setRoomStatus.mock.calls, [[""]]);
  await act(async () => void fireEvent.submit(screen.getByRole("dialog").querySelector("form")!));
  assert.deepEqual(table.send.mock.calls, [[{ type: "exchange", from: 100, to: 5, count: 1 }]]);
  await table.update(roomState({ deathmatch: match() }), {
    roomPending: true,
    roomStatus: "操作を反映できませんでした",
  });
  const dialog = screen.getByRole("dialog");
  assert.ok(dialog.querySelector("fieldset:disabled"));
  assert.match(dialog.textContent!, /操作を反映できませんでした/);
});

test("練習の終了はホストにだけ出て、押すと終了を頼む", async () => {
  const table = await openTable(roomState({ practice: practice(), role: "participant" }));
  assert.ok(noButton("練習を終了"));
  await table.update(roomState({ practice: practice() }));
  await click("練習を終了");
  assert.equal(table.endPractice.mock.calls.length, 1);
});

test("練習のBET受付中は「BETを確定」が出て、押すと確定を送る", async () => {
  const table = await openTable(roomState({ practice: practice() }));
  await click("BETを確定");
  assert.deepEqual(table.send.mock.calls, [[{ type: "confirmBet" }]]);
});

test("順位戦でない試合の操作欄で「BETを確定」を押すと、確定を送る", async () => {
  const table = await openTable(
    roomState({ deathmatch: match({ endsAt: Date.now() + 60_000 }, { stake: 100 }) }),
  );
  await click("BETを確定");
  assert.deepEqual(table.send.mock.calls, [[{ type: "confirmBet" }]]);
});

test("待機画面は、ROULETTEに入っている時だけ重ねる", async () => {
  const waiting = { room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS } };
  const table = await openTable(roomState(waiting));
  assert.ok(noButton("ゲーム開始"));
  await table.update(
    roomState({ ...waiting, floor: { ...inGame, targetGameId: "splender-roulette" } }),
  );
  assert.ok(noButton("ゲーム開始"));
  await table.update(roomState({ ...waiting, floor: inGame }));
  assert.ok(button("ゲーム開始"));
});

test("入り直して移動の番号が変わると、待機画面を作り直し、開いていた設定を閉じる", async () => {
  const waiting = { room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS }, floor: inGame };
  const table = await openTable(roomState(waiting));
  await click("ゲームルール設定");
  assert.ok(screen.getByRole("dialog"));
  await table.update(roomState({ ...waiting, floor: { ...inGame, transitionId: 3 } }));
  assert.ok(!screen.queryByRole("dialog"));
});

test("画面を操作すると、音の準備をする", async () => {
  const created = vi.fn();
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      close = () => Promise.resolve();
      constructor() {
        created();
      }
    },
  );
  await openTable(roomState());
  assert.equal(created.mock.calls.length, 0);
  fireEvent.pointerDown(button("全画面"));
  assert.ok(created.mock.calls.length > 0);
});

for (const [name, changes] of [
  ["受付を締め切った後", { round: { id: 1, phase: "closed" } }],
  ["精算中", { round: { id: 1, phase: "settling", number: 17 }, settlement: null }],
  ["脱落の演出中", { round: { id: 1, phase: "elimination", number: 17 } }],
  ["順位の演出中", { round: { id: 1, phase: "presentation", number: 17 } }],
  ["当選番号の演出中", { round: { id: 1, phase: "result", number: 17 } }],
] as const)
  test(`${name}は、盤の画面が操作できない`, async () => {
    holdAnimations();
    await openTable(roomState(changes));
    assert.ok(board().closest("[inert]"));
  });

test("BLUFFの回転中の当たり目には、推理の投票を含まないと添える", async () => {
  await openTable(
    roomState({
      round: { id: 1, phase: "spinning" },
      bets: [bet()],
      room: { phase: "playing", settings: selectGameMode(undefined, BLUFF) },
    }),
  );
  assert.ok(screen.getByText("推理の投票による増減は含みません。"));
});

test("当選番号は、下の状況にも出る", async () => {
  await openTable(roomState({ round: { id: 1, phase: "result", number: 17 } }));
  assert.match(document.querySelector(".integrated-feedback")!.textContent!, /当選 17/);
});

test("結果のない終了の段階では、BETの操作欄を出さない", async () => {
  await openTable(roomState({ round: { id: 1, phase: "finished" } }));
  assert.ok(!screen.queryByRole("group", { name: "額面を選択" }));
});

test("コインの上限に届くと、知らせを出す", async () => {
  await openTable(roomState(), { chipLimited: true });
  assert.match(document.querySelector(".integrated-controls")!.textContent!, /上限|枚まで/);
});

test("やり直しの「もう一度回す」は回転を頼み、返事を待つ間は押せない", async () => {
  const retry = roomState({ round: { id: 1, phase: "retry" } });
  const table = await openTable(retry);
  await click("もう一度回す");
  assert.deepEqual(table.send.mock.calls, [[{ type: "start" }]]);
  await table.update(retry, { roomPending: true });
  assert.equal(button("もう一度回す").disabled, true);
});

const voting = (changes: Record<string, unknown> = {}) =>
  roomState({
    owner: "blue",
    role: "participant",
    round: { id: 1, phase: "bluffVoting", number: 17 },
    npcs: { red: { number: 1, preference: "random" } },
    deathmatch: match(),
    bluff: {
      stage: "voting",
      since: 0,
      confirmed: [],
      evidence: [
        { owner: "red", stake: 100, payout: 0, bets: [] },
        { owner: "blue", stake: 100, payout: 0, bets: [] },
      ],
    },
    ...changes,
  });

test("BLUFFの投票には当選番号、自分の席、NPCの名前が出て、選んだ投票を送る", async () => {
  const table = await openTable(voting());
  const panel = screen.getByRole("region", { name: "BLUFF 投票" });
  assert.match(panel.textContent!, /当選 17/);
  assert.match(panel.textContent!, /PLAYER 02（自分）/);
  assert.ok(noButton("投票受付を終了"));
  await click("NPC 01に投票");
  assert.deepEqual(table.send.mock.calls, [[{ type: "selectBluffVote", choice: "red" }]]);
});

test("BLUFFの投票は、返事を待つ間は押せず、失敗の知らせを出す", async () => {
  await openTable(voting(), { roomPending: true, roomStatus: "操作を反映できませんでした" });
  assert.equal(button("NPC 01に投票").disabled, true);
  assert.equal(screen.getByRole("alert").textContent, "操作を反映できませんでした");
});

test("BLUFFで脱落した人には、投票のボタンがない", async () => {
  await openTable(
    voting({
      deathmatch: match({ players: { red: PLAYER, blue: { ...PLAYER, eliminated: true } } }),
    }),
  );
  assert.ok(noButton("投票を確定"));
});

const results = (changes: Record<string, unknown> = {}, matchChanges = {}) =>
  roomState({
    round: { id: 1, phase: "finished", number: 17 },
    floor: inGame,
    deathmatch: match({
      result: { kind: "draw", winners: ["red", "blue"] },
      finishedAt: Date.now(),
      ...matchChanges,
    }),
    ...changes,
  });

test("試合の結果は、回が終わってから出し、モード名と統計を表示する", async () => {
  const settings = selectGameMode(undefined, TARGET_RACE);
  const over = results({
    room: { phase: "finished", settings },
    statistics: { maxPayout: 43_210, series: {} },
  });
  const table = await openTable({ ...over, round: { id: 1, phase: "result", number: 17 } });
  assert.ok(!screen.queryByRole("region", { name: "最終結果" }));
  await table.update(over);
  const panel = screen.getByRole("region", { name: "最終結果" });
  assert.match(panel.textContent!, /TARGET RACE/);
  assert.match(panel.textContent!, /43,210/);
});

test("試合に勝った席の人には、勝利の演出が出る", async () => {
  await openTable(results({ owner: "blue" }, { result: { kind: "win", winners: ["blue"] } }));
  assert.ok(screen.getByRole("status", { name: "YOU WIN" }));
});

test("結果の画面で参加者は、ホストの操作を待つ", async () => {
  await openTable(results({ role: "participant" }));
  assert.ok(screen.getByText("ホストの操作を待っています"));
  assert.ok(noButton("ロビーへ戻る"));
});

test("結果の画面の「ロビーへ戻る」は、移動の番号を付けてフロアに戻る命令を送る", async () => {
  const table = await openTable(results({ floor: { ...inGame, transitionId: 7 } }));
  await click("ロビーへ戻る");
  assert.deepEqual(table.send.mock.calls, [[{ type: "returnToFloor", transitionId: 7 }]]);
  assert.equal(table.setRoomStatus.mock.calls.length, 0);
});

test("フロアに戻る命令を送れない時は、再接続を案内する", async () => {
  const table = await openTable(results(), { send: () => false });
  await click("ロビーへ戻る");
  assert.deepEqual(table.setRoomStatus.mock.calls, [["再接続してから待機画面へ戻ってください"]]);
});

test("結果の画面は知らせを表示し、返事を待つ間はボタンを押せない", async () => {
  await openTable(results({}, { competition: ranked() }), {
    roomPending: true,
    roomStatus: "操作を反映できませんでした",
  });
  assert.ok(screen.getByText("操作を反映できませんでした"));
  assert.equal(button("ロビーへ戻る").disabled, true);
  assert.equal(button("再対戦").disabled, true);
});

test("返事を待つ間は、時間切れの自動の戻りを送らない", async () => {
  const table = await openTable(results({}, { finishedAt: Date.now() - MATCH_RESULTS_MS - 1 }), {
    roomPending: true,
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.equal(table.send.mock.calls.length, 0);
});

test("順位戦の結果では再対戦と設定に戻るを送り、順位戦でなければ再対戦がない", async () => {
  const table = await openTable(results());
  assert.ok(noButton("再対戦"));
  await table.update(results({}, { competition: ranked() }));
  await click("再対戦");
  await click("ゲーム設定へ戻る");
  assert.deepEqual(table.send.mock.calls, [[{ type: "rematch" }], [{ type: "returnToSettings" }]]);
});

test("ゲーム画面の外の結果には、設定に戻るがない", async () => {
  await openTable(results({ floor: undefined }));
  assert.ok(noButton("ゲーム設定へ戻る"));
});

test("再対戦は、人数が足りないと押せない(BLUFFは3人必要)", async () => {
  const competition = ranked();
  const table = await openTable(results({ players: ["red"] }, { competition }));
  assert.equal(button("再対戦").disabled, true);
  await table.update(results({}, { competition }));
  assert.equal(button("再対戦").disabled, false);
  await table.update(
    results(
      { room: { phase: "finished", settings: selectGameMode(undefined, BLUFF) } },
      { competition },
    ),
  );
  assert.equal(button("再対戦").disabled, true);
});

const settling = (changes: Record<string, unknown> = {}) =>
  roomState({
    round: { id: 1, phase: "settling", number: 17 },
    settlement: { winning: [], losing: [] },
    holdings: { red: 4_321, blue: 1_000, green: 500 },
    players: ["red", "blue", "green"],
    npcs: { blue: { number: 1, preference: "random" } },
    owner: "green",
    ...changes,
  });

const summary = () => screen.queryByRole("status", { name: "精算表" });

test("精算表には、参加者の名前、自分の行、手持ちが出て、待機に戻ると消える", async () => {
  const table = await openTable(settling());
  const rows = [...summary()!.querySelectorAll("tbody tr")];
  assert.equal(rows.length, 3);
  assert.match(summary()!.textContent!, /NPC 01/);
  assert.match(summary()!.textContent!, /4,321/);
  const own = rows.find((row) => row.textContent!.includes("あなた"))!;
  assert.match(own.textContent!, /500/);
  await table.update(
    roomState({ room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS }, owner: "green" }),
  );
  assert.ok(!summary());
});

test("BLUFFの精算では、精算表を出さない", async () => {
  await openTable(
    settling({ room: { phase: "playing", settings: selectGameMode(undefined, BLUFF) } }),
  );
  assert.ok(!summary());
});

test("裏のタブで精算の段階になると、演出をせずに完了を知らせる", async () => {
  setHidden(true);
  const table = await openTable(settling());
  assert.equal(table.scene().playSettlement.mock.calls.length, 0);
  assert.deepEqual(table.completeSettlement.mock.calls, [[1]]);
});

test("順位戦の1回目の受付が始まると、3Dの卓を初期状態に戻す。回転の値があれば戻さない", async () => {
  const table = await openTable(roomState());
  const reset = table.scene().reset;
  await table.update(roomState({ deathmatch: match({ competition: ranked() }), wheel: {} }));
  assert.equal(reset.mock.calls.length, 0);
  await table.update(roomState({ deathmatch: match({ competition: ranked() }) }));
  assert.equal(reset.mock.calls.length, 1);
});

test("BLUFFのうそつきの受付中は、盤の当選番号を光らせる", async () => {
  const table = await openTable(roomState());
  const setSecretPocket = vi.fn();
  Object.assign(table.scene(), { setSecretPocket });
  await table.update(roomState({ bluff: { stage: "betting", pocket: 17 } }));
  assert.deepEqual(setSecretPocket.mock.calls.at(-1), [17]);
});

test("受付を締め切ると、締め切りの演出が出る", async () => {
  holdAnimations();
  await openTable(roomState({ round: { id: 1, phase: "closed" } }));
  assert.ok(screen.getByRole("status", { name: "BET受付終了" }));
});

test("脱落者が出ると、脱落の演出が出る", async () => {
  await openTable(
    roomState({
      round: { id: 1, phase: "elimination", number: 17 },
      deathmatch: match({
        elimination: {
          id: 1,
          startsAt: Date.now(),
          endsAt: Date.now() + 5000,
          eliminated: ["blue"],
          survivors: 1,
        },
      }),
    }),
  );
  assert.ok(screen.getByRole("status", { name: "ELIMINATED" }));
});

test("当選番号の演出が終わると、演出を消して、盤を操作できる", async () => {
  vi.useFakeTimers();
  try {
    await openTable(roomState({ round: { id: 1, phase: "result", number: 17 } }));
    assert.ok(screen.getByTestId("result-reveal"));
    await act(() => vi.advanceTimersByTimeAsync(RESULT_REVEAL_MS + 100));
    assert.ok(!screen.queryByTestId("result-reveal"));
    assert.ok(!board().closest("[inert]"));
  } finally {
    vi.useRealTimers();
  }
});
