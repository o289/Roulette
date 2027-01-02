// @vitest-environment jsdom
// ROULETTE の画面の、BETと卓の操作を守るテスト(#245)。
import assert from "node:assert/strict";
import { act, fireEvent, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import { RESULT_REVEAL_MS } from "../../shared/round-timing.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import {
  PLAYER,
  match,
  ranked,
  roomState,
  practice,
  inGame,
  openTable,
  holdAnimations,
  button,
  noButton,
  addCoin,
  board,
  click,
  dropOnBoard,
  useRouletteScreenTest,
} from "./helpers/roulette-screen.tsx";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useRouletteScreenTest();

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

test("順位戦の1回目の受付が始まると、3Dの卓を初期状態に戻す。回転の値があれば戻さない", async () => {
  const table = await openTable(roomState());
  const reset = table.scene().reset;
  await table.update(roomState({ deathmatch: match({ competition: ranked() }), wheel: {} }));
  assert.equal(reset.mock.calls.length, 0);
  await table.update(roomState({ deathmatch: match({ competition: ranked() }) }));
  assert.equal(reset.mock.calls.length, 1);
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
