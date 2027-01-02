// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import { RouletteGame } from "../../src/games/roulette/roulette-game.tsx";
import type { TableDebugApi } from "../../src/games/roulette/table-debug.ts";
import type { RoomSession } from "../../src/game/use-room-session.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { rouletteLink } from "./helpers/roulette-link.ts";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useScreenTest();

beforeEach(() => {
  tableScene.reset();
  // jsdom にはポインターをつかむ機能と、座標の下の要素を調べる機能がない。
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

const settling = (changes: Record<string, unknown> = {}) =>
  roomState({ round: { id: 1, phase: "settling", number: 17 }, settlement: {}, ...changes });

/** 画面を開く。`update` で、部屋の状態を差し替える。 */
async function openTable(initial: RoomSnapshot) {
  const send = vi.fn(() => true);
  const completeSettlement = vi.fn();
  const reportScene = vi.fn();
  let debug: TableDebugApi | null = null;
  const link = rouletteLink(
    (command) => (send as (value: unknown) => boolean)(command),
    completeSettlement,
  );
  const fixed = {
    entry: { roomId: "ABC123", connectDedicated: link.connect },
    roomStatus: "",
    setRoomStatus: vi.fn(),
    roomPending: false,
    chipLimited: false,
    replaced: false,
    returnGate: { request: vi.fn(), reset: vi.fn(), settle: vi.fn() },
    connection: { current: { abortMatch: vi.fn() } },
    listen: () => () => {},
    send,
  };
  const memory = {};
  const onDebugApi = (api: TableDebugApi | null) => {
    debug = api;
  };
  const element = (room: RoomSnapshot) => (
    <RouletteGame
      session={{ ...fixed, room: link.split(room).common } as unknown as RoomSession}
      reportScene={reportScene}
      memory={memory}
      onDebugApi={onDebugApi}
    />
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(element(initial));
  });
  await link.deliver(link.split(initial).table);
  return {
    send,
    completeSettlement,
    reportScene,
    debug: () => debug!,
    /** 卓から状態の知らせを届ける。 */
    receive: (room: RoomSnapshot) => link.deliver(link.split(room).table),
    close: () => view.unmount(),
    async update(room: RoomSnapshot) {
      await act(async () => view.rerender(element(room)));
      await link.deliver(link.split(room).table, "undo");
    },
    scene: () => tableScene.instances.at(-1)!,
  };
}

const addCoin = () => screen.getByRole("button", { name: "100のコインを追加" });
const undoButton = () => screen.getByRole("button", { name: "1つ戻す" });
const selectedCount = () => document.getElementById("bet-counts-100")!.textContent;
const board = () => screen.getByLabelText("ルーレットテーブル統合3Dシーン");

test("BET受付中にコインを選んで盤に置くと、置いた内容がサーバーへ送られる", async () => {
  const table = await openTable(roomState());
  fireEvent.click(addCoin());
  await act(async () => {
    fireEvent.pointerDown(board(), { pointerId: 1, isPrimary: true, button: 0 });
  });
  await act(async () => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
  assert.deepEqual(table.send.mock.calls, [
    [{ type: "place", betId: "straight:17", values: [100] }],
  ]);
});

test("コインを選んだ状態で元に戻すと、サーバーへは送らず選択が1つ減る", async () => {
  const table = await openTable(roomState());
  fireEvent.click(addCoin());
  fireEvent.click(addCoin());
  assert.match(selectedCount()!, /選択：2枚/);
  fireEvent.click(undoButton());
  assert.match(selectedCount()!, /選択：1枚/);
  assert.equal(table.send.mock.calls.length, 0);
});

test("コインを選んでいない時に元に戻すと、取り消しがサーバーへ送られる", async () => {
  const table = await openTable(
    roomState({
      bets: [{ id: "c1", batchId: "b1", owner: "red", betId: "straight:17", amount: 100 }],
    }),
  );
  fireEvent.click(undoButton());
  assert.deepEqual(table.send.mock.calls, [[{ type: "undo" }]]);
});

test("精算の段階になると、演出を再生した後、完了を1回だけ知らせる", async () => {
  let finish!: () => void;
  tableScene.settlement = () => new Promise<void>((resolve) => (finish = resolve));
  tableScene.holdCamera = true;
  const bets = [{ id: "c1", batchId: "b1", owner: "red", betId: "straight:17", amount: 100 }];
  const settlement = { winning: [] };
  const practice = { confirmed: [], roundNumber: 1, playerCount: 2 };
  // 精算の途中で画面を開いた場合(つなぎ直しなど)。
  const table = await openTable(settling({ bets, settlement, practice }));
  // 視点がBET盤に切り替わるまで、演出は始めない。
  assert.equal(table.scene().playSettlement.mock.calls.length, 0);
  await act(async () => tableScene.finishCamera());
  const args = table.scene().playSettlement.mock.calls[0]!;
  assert.deepEqual(args.slice(0, 3), [bets, settlement, 17]);
  assert.equal(args[5], true);
  assert.equal(table.completeSettlement.mock.calls.length, 0);
  assert.ok(screen.getByText(/精算準備中/));
  await act(async () => finish());
  assert.ok(!screen.queryByText(/精算準備中/));
  assert.deepEqual(table.completeSettlement.mock.calls, [[1]]);
  await table.update(roomState({ round: { id: 2, phase: "open" }, practice }));
  await act(async () => tableScene.finishCamera());
  assert.ok(!board().closest("[inert]"));
});

test("同じ回の状態がもう一度届いても、精算の演出は再生し直さない", async () => {
  let finish!: () => void;
  tableScene.settlement = () => new Promise<void>((resolve) => (finish = resolve));
  const table = await openTable(roomState());
  await table.update(settling());
  const signal = table.scene().playSettlement.mock.calls[0]!.at(-1) as AbortSignal;
  // 再生の途中で届いても、演出を止めず、完了も知らせない。
  await table.update(settling({ settlement: {} }));
  assert.equal(signal.aborted, false);
  assert.equal(table.completeSettlement.mock.calls.length, 0);
  await act(async () => finish());
  // つなぎ直しのように、精算の内容が一度消えてから、同じ回がもう一度届く。
  await table.update(settling({ settlement: null }));
  await table.update(settling());
  assert.equal(table.scene().playSettlement.mock.calls.length, 1);
});

test("精算の途中でタブが裏に回ると、演出を止めて完了を知らせる", async () => {
  let finish!: () => void;
  tableScene.settlement = () => new Promise<void>((resolve) => (finish = resolve));
  const table = await openTable(roomState());
  await table.update(settling());
  await act(async () => {
    setHidden(true);
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const signal = table.scene().playSettlement.mock.calls[0]!.at(-1) as AbortSignal;
  assert.equal(signal.aborted, true);
  // 止めた演出が後から終わっても、もう一度は知らせない。
  await act(async () => finish());
  assert.deepEqual(table.completeSettlement.mock.calls, [[1]]);
});

test("3Dの卓を作れない状態が続くと、枠へ失敗を知らせる", async () => {
  tableScene.failing = true;
  const table = await openTable(roomState());
  await act(async () => {});
  assert.equal(tableScene.instances.length, 2);
  assert.deepEqual(table.reportScene.mock.calls.at(-1), [
    { ready: false, failed: true, errorScreen: "unavailable" },
  ]);
});

test("開発パネルから受付終了の演出を流すと、終わった後はBET受付の状態へ戻る", async () => {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  Element.prototype.animate = () => ({ finished, cancel() {} }) as unknown as Animation;
  const table = await openTable(roomState());
  await act(async () => table.debug().previewBetClose());
  assert.ok(screen.getByRole("status", { name: "BET受付終了" }));
  assert.ok(addCoin().closest("[inert]"));
  await act(async () => finish());
  assert.ok(!screen.queryByRole("status", { name: "BET受付終了" }));
  assert.ok(!addCoin().closest("[inert]"));
  assert.equal((addCoin() as HTMLButtonElement).disabled, false);
  // 視点がBET盤へ戻り、コインを選んで盤に置ける。
  assert.equal(table.scene().setCameraFocus.mock.calls.at(-1)![0], "board");
  fireEvent.click(addCoin());
  assert.match(selectedCount()!, /選択：1枚/);
  await act(async () => {
    fireEvent.pointerDown(board(), { pointerId: 1, isPrimary: true, button: 0 });
  });
  await act(async () => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
  assert.equal(table.send.mock.calls.length, 1);
});

test("BLUFFの投票中は、盤の画面が操作できない", async () => {
  await openTable(
    roomState({
      round: { id: 1, phase: "bluffVoting", number: 17 },
      deathmatch: match(),
      bluff: { stage: "voting", since: 0, evidence: [], confirmed: [] },
    }),
  );
  assert.ok(screen.getByRole("region", { name: "BLUFF 投票" }));
  assert.ok(board().closest("[inert]"));
});

test("練習モードの時だけ、練習の欄が出る", async () => {
  const table = await openTable(roomState());
  assert.ok(!screen.queryByRole("complementary", { name: "プラクティスモード" }));
  await table.update(roomState({ practice: { confirmed: [], roundNumber: 1, playerCount: 2 } }));
  assert.ok(screen.getByRole("complementary", { name: "プラクティスモード" }));
});

test("順位を競うモードの時だけ、順位表が出る", async () => {
  const table = await openTable(roomState({ deathmatch: match() }));
  assert.ok(!screen.queryByRole("complementary", { name: "順位表" }));
  const standings = [{ owner: "red", rank: 1, assets: 1000, totalBet: 0, eliminated: false }];
  await table.update(
    roomState({
      deathmatch: match({
        competition: { roundLimit: 10, initialFunds: 1000, standings, settledRounds: 0 },
      }),
    }),
  );
  assert.ok(screen.getByRole("complementary", { name: "順位表" }));
});

test("結果の段階になると、当選番号の演出が出る", async () => {
  const table = await openTable(roomState());
  assert.ok(!screen.queryByTestId("result-reveal"));
  await table.update(roomState({ round: { id: 1, phase: "result", number: 17 } }));
  assert.equal(screen.getByTestId("result-reveal").dataset.resultNumber, "17");
});

test("回転の段階になると、BETの操作欄が隠れる", async () => {
  const table = await openTable(roomState());
  assert.ok(screen.getByRole("group", { name: "額面を選択" }));
  await table.update(roomState({ round: { id: 1, phase: "spinning" } }));
  assert.ok(!screen.queryByRole("group", { name: "額面を選択" }));
});

test("練習モードでBETを確定した後は、コインを追加できない", async () => {
  const table = await openTable(
    roomState({ practice: { confirmed: [], roundNumber: 1, playerCount: 2 } }),
  );
  assert.equal((addCoin() as HTMLButtonElement).disabled, false);
  await table.update(
    roomState({ practice: { confirmed: ["red"], roundNumber: 1, playerCount: 2 } }),
  );
  assert.equal((addCoin() as HTMLButtonElement).disabled, true);
});

test("脱落した人には、観戦パネルが出る", async () => {
  const table = await openTable(roomState({ deathmatch: match() }));
  assert.ok(!screen.queryByRole("region", { name: "観戦パネル" }));
  await table.update(roomState({ deathmatch: match({}, { eliminated: true }) }));
  assert.ok(screen.getByRole("region", { name: "観戦パネル" }));
});

test("やり直しの段階では、ホストにだけ「もう一度回す」が出る", async () => {
  const table = await openTable(
    roomState({ round: { id: 1, phase: "retry" }, role: "participant" }),
  );
  assert.ok(!screen.queryByRole("button", { name: "もう一度回す" }));
  await table.update(roomState({ round: { id: 1, phase: "retry" }, role: "host" }));
  assert.ok(screen.getByRole("button", { name: "もう一度回す" }));
});

const BET = { id: "c1", batchId: "b1", owner: "red", betId: "straight:17", amount: 100 };

test("BETがある状態で画面を開くと、そのBETが3Dの卓に出る", async () => {
  const table = await openTable(roomState({ bets: [BET] }));
  assert.deepEqual(table.scene().setBets.mock.calls.at(-1)![0], [BET]);
});

test("精算の演出を出し終えた後に同じ回の状態が届いても、BETを卓に置き直さない", async () => {
  const table = await openTable(roomState({ bets: [BET] }));
  await table.update(settling({ bets: [BET] }));
  assert.deepEqual(table.completeSettlement.mock.calls, [[1]]);
  table.scene().setBets.mockClear();
  await table.update(settling({ bets: [BET] }));
  assert.equal(table.scene().setBets.mock.calls.length, 0);
});

test("コインを選ぶと、選んだコインが3Dの卓に出る", async () => {
  const table = await openTable(roomState());
  fireEvent.click(addCoin());
  assert.deepEqual(table.scene().showSelectedChips.mock.calls.at(-1)!.slice(0, 2), ["red", [100]]);
});

test("受付が終わった知らせが届くと、ドラッグを取り消し、選択を消す", async () => {
  const table = await openTable(roomState());
  fireEvent.click(addCoin());
  await act(async () => {
    fireEvent.pointerDown(board(), { pointerId: 1, isPrimary: true, button: 0 });
  });
  await table.receive(roomState({ deathmatch: match({}, { confirmed: true }) }));
  assert.equal(table.scene().cancelBoardDrag.mock.calls.length, 1);
  assert.match(selectedCount()!, /選択：0枚/);
  await act(async () => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
  assert.equal(table.send.mock.calls.length, 0);
});

/** 音を使えるようにし、閉じる処理が呼ばれたかを確かめられるようにする。 */
function fakeAudio() {
  const close = vi.fn(() => Promise.resolve());
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      close = close;
    },
  );
  return close;
}

test("画面を閉じると、3Dの卓を片付ける", async () => {
  const close = fakeAudio();
  const table = await openTable(roomState());
  // 画面を一度操作すると、音が使えるようになる。
  fireEvent.pointerDown(board(), { pointerId: 1 });
  const scene = table.scene();
  assert.equal(scene.dispose.mock.calls.length, 0);
  table.close();
  assert.equal(scene.dispose.mock.calls.length, 1);
  assert.equal(close.mock.calls.length, 1);
});

test("待機に戻ると、3Dの卓を初期状態に戻し、音を閉じる", async () => {
  const close = fakeAudio();
  const table = await openTable(roomState());
  // 画面を一度操作すると、音が使えるようになる。
  fireEvent.pointerDown(board(), { pointerId: 1 });
  assert.equal(table.scene().reset.mock.calls.length, 0);
  await table.update(roomState({ room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS } }));
  assert.equal(table.scene().reset.mock.calls.length, 1);
  assert.equal(close.mock.calls.length, 1);
});

test("両替できなくなると、両替の窓が閉じる", async () => {
  const table = await openTable(roomState({ deathmatch: match() }));
  fireEvent.click(screen.getByRole("button", { name: "両替" }));
  assert.ok(screen.getByRole("dialog"));
  await table.update(roomState({ deathmatch: match({}, { confirmed: true }) }));
  assert.ok(!screen.queryByRole("dialog"));
  // もう一度両替できる状態になっても、閉じた窓は開き直さない。
  await table.update(roomState({ deathmatch: match() }));
  assert.ok(!screen.queryByRole("dialog"));
});
