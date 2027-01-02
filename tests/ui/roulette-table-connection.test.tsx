// @vitest-environment jsdom
// ROULETTE の画面の、卓への接続(#247)。
import assert from "node:assert/strict";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { commonState, fakeTableConnector, tableState } from "./helpers/fake-roulette-table.ts";
import { feedback, openRoom } from "./helpers/open-room.tsx";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useScreenTest();
beforeEach(() => {
  tableScene.reset();
  sessionStorage.clear();
});

const addCoin = () =>
  screen.queryByRole<HTMLButtonElement>("button", { name: "100のコインを追加" });
const cannotOperate = () => {
  const button = addCoin();
  return !button || button.disabled || Boolean(button.closest("[inert]"));
};

test("ROULETTEの試合が始まると卓へつなぎ、待機に戻ると卓の接続を閉じる", async () => {
  const table = fakeTableConnector();
  const room = await openRoom({ connectDedicated: table.connect });
  await room.state(commonState(false));
  assert.equal(table.links.length, 0, "待機中は卓につながない");
  await room.state(commonState(true));
  assert.equal(table.links.length, 1);
  assert.equal(table.link().gameId, "roulette");
  await table.open(tableState());
  assert.equal(addCoin()?.disabled, false);
  // 共通の部屋の状態が続けて届いても、つなぎ直さない。
  await room.state(commonState(true, { players: ["red"] }));
  assert.equal(table.links.length, 1);
  assert.equal(table.link().close.mock.calls.length, 0);
  await room.state(commonState(false), "returnToSettings");
  assert.equal(table.link().close.mock.calls.length, 1);
  assert.equal(table.links.length, 1);
  assert.ok(screen.getByRole("button", { name: "ゲーム開始" }));
});

test("卓の接続が切れている間は操作できず、再接続中と出る", async () => {
  const table = fakeTableConnector();
  const room = await openRoom({ connectDedicated: table.connect });
  await room.state(commonState(true));
  await table.open(tableState());
  assert.equal(cannotOperate(), false);
  await table.drop();
  assert.equal(cannotOperate(), true);
  assert.match(feedback(), /再接続中/);
  await table.open(tableState());
  assert.equal(cannotOperate(), false);
  assert.doesNotMatch(feedback(), /再接続中/);
});

test("共通の接続が切れている間も、卓の操作はできない", async () => {
  const table = fakeTableConnector();
  const room = await openRoom({ connectDedicated: table.connect });
  await room.state(commonState(true));
  await table.open(tableState());
  await room.drop();
  assert.equal(cannotOperate(), true);
  assert.match(feedback(), /再接続中/);
});

test("別の接続に引き継がれた画面は、卓の接続も閉じ、つなぎ直さない", async () => {
  const table = fakeTableConnector();
  const room = await openRoom({ connectDedicated: table.connect });
  await room.state(commonState(true));
  await table.open(tableState());
  await room.receive({ type: "error", code: "replaced" });
  assert.ok(table.link().close.mock.calls.length >= 1);
  await room.state(commonState(true));
  assert.equal(table.links.length, 1);
});

test("卓の命令の返事を待つ間は操作できず、返事かエラーで戻る", async () => {
  const table = fakeTableConnector();
  const room = await openRoom({ connectDedicated: table.connect });
  await room.state(commonState(true));
  await table.open(tableState());
  const confirm = () =>
    act(async () => void fireEvent.click(screen.getByRole("button", { name: "BETを確定" })));
  await confirm();
  assert.deepEqual(table.link().send.mock.calls.at(-1), [{ type: "confirmBet", roundId: 2 }]);
  assert.equal(addCoin()?.disabled, true);
  // 返事の印がない状態では、戻らない。
  await table.receive({ type: "state", state: tableState() });
  assert.equal(addCoin()?.disabled, true);
  await table.receive({ type: "state", state: tableState(), accepted: "confirmBet" });
  assert.equal(addCoin()?.disabled, false);
  await confirm();
  assert.equal(addCoin()?.disabled, true);
  await table.receive({ type: "error", code: "rejected" });
  assert.equal(addCoin()?.disabled, false);
});

test("選んだチップは、卓の接続が切れてつなぎ直すと消える", async () => {
  const table = fakeTableConnector();
  const room = await openRoom({ connectDedicated: table.connect });
  await room.state(commonState(true));
  await table.open(tableState());
  const select = () => act(async () => void fireEvent.click(addCoin()!));
  const selected = () => addCoin()!.textContent!.match(/選択：(\d+)枚/)![1];
  await select();
  assert.equal(selected(), "1");
  await table.drop();
  await table.open(tableState());
  assert.equal(selected(), "0");
  // つなぎ直した後の、2つ目より後の状態では消さない。
  await select();
  await table.receive({ type: "state", state: tableState() });
  assert.equal(selected(), "1");
  // 共通の接続が切れてつなぎ直した場合も、消える。
  await room.drop();
  await room.state(commonState(true));
  await table.open(tableState());
  assert.equal(selected(), "0");
});

class FakeSocket {
  static readonly OPEN = 1;
  static made: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: { type: string }[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor(readonly url: URL | string) {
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

test("ROULETTEの卓の命令に8秒返事がないと、つなぎ直す", async () => {
  FakeSocket.made = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  sessionStorage.setItem("roulette-room:ABC123", "secret");
  const room = await openRoom();
  vi.useFakeTimers();
  try {
    await room.state(commonState(true));
    assert.equal(FakeSocket.made.length, 1);
    const socket = FakeSocket.made[0]!;
    assert.match(String(socket.url), /\/api\/rooms\/ABC123\/roulette\/ws$/);
    const reply = async (message: object) => act(async () => socket.receive(message));
    await act(async () => socket.onopen!());
    // 共通の部屋で保存した合言葉で、卓に参加する。
    assert.deepEqual(socket.sent, [{ type: "join", name: "参加者", token: "secret" }]);
    await reply({ type: "joined", token: "secret" });
    await reply({ type: "state", state: tableState({ serverTime: Date.now() }) });
    const confirm = () =>
      act(async () => void fireEvent.click(screen.getByRole("button", { name: "BETを確定" })));
    await confirm();
    assert.equal(socket.sent.at(-1)?.type, "confirmBet");
    // 返事が届けば、接続はそのまま。
    await reply({
      type: "state",
      state: tableState({ serverTime: Date.now() }),
      accepted: "confirmBet",
    });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    assert.equal(FakeSocket.made.length, 1);
    await confirm();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    // 返事の印がない状態やコマが届いても、返事を待つ時間は延びず、終わりもしない。
    await reply({ type: "state", state: tableState({ serverTime: Date.now() }) });
    await reply({ type: "wheel", roundId: 2, frame: { finished: false } });
    await act(() => vi.advanceTimersByTimeAsync(3_999));
    assert.equal(socket.readyState, FakeSocket.OPEN);
    await act(() => vi.advanceTimersByTimeAsync(1));
    assert.equal(socket.readyState, 3);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    assert.equal(FakeSocket.made.length, 2);
  } finally {
    vi.useRealTimers();
  }
});
