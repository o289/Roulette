import assert from "node:assert/strict";
import { test, afterAll, vi } from "vite-plus/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { MATCH_RESULTS_MS } from "../../shared/round-timing.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import type { RoomMessage } from "../../shared/protocol.ts";

const server = await createServer({
  configFile: false,
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
afterAll(() => server.close());
const load = (path: string) => server.ssrLoadModule(`/src/games/common/presentation/${path}`);

async function footer(props: Record<string, unknown>) {
  const { MatchResultActions } = await load("match-result-actions.tsx");
  const html = renderToStaticMarkup(
    createElement(MatchResultActions, {
      resultsAt: Date.now(),
      onReturnToWaiting() {},
      onRematch() {},
      onReturnToSettings() {},
      ...props,
    }),
  );
  const buttons = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, text]) => text);
  return { html, buttons };
}

test("ゲストの結果画面には、再対戦・ゲーム設定へ戻る・ロビーへ戻るを表示しない", async () => {
  assert.deepEqual((await footer({ isHost: false })).buttons, []);
});

test("ゲストは、30秒経っても戻る操作を送らない", async ({ onTestFinished }) => {
  const { scheduleAutoReturn } = await load("match-result-actions-model.ts");
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
  onTestFinished(() => void vi.useRealTimers());
  let sent = 0;
  scheduleAutoReturn(false, Date.now() + MATCH_RESULTS_MS, () => sent++);
  vi.advanceTimersByTime(MATCH_RESULTS_MS * 2);
  assert.equal(sent, 0);
});

test("ゲストには、残り秒数の代わりに「ホストの操作を待っています」を表示する", async () => {
  const { html } = await footer({ isHost: false });
  assert.match(html, /ホストの操作を待っています/);
  assert.doesNotMatch(html, /秒/);
});

test("ホストには、今までどおりボタンを表示し、30秒で自動で戻る", async ({ onTestFinished }) => {
  const { html, buttons } = await footer({ isHost: true });
  assert.deepEqual(buttons, ["再対戦", "ゲーム設定へ戻る", "ロビーへ戻る"]);
  assert.match(html, /ロビーに戻るまで 30 秒/);
  const { scheduleAutoReturn } = await load("match-result-actions-model.ts");
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
  onTestFinished(() => void vi.useRealTimers());
  let sent = 0;
  scheduleAutoReturn(true, Date.now() + MATCH_RESULTS_MS, () => sent++);
  vi.advanceTimersByTime(MATCH_RESULTS_MS - 1);
  assert.equal(sent, 0);
  vi.advanceTimersByTime(1);
  assert.equal(sent, 1);
});

test("対応していないゲームでは、ホストにも「ゲーム設定へ戻る」を表示しない", async () => {
  const { buttons } = await footer({ isHost: true, onReturnToSettings: undefined });
  assert.deepEqual(buttons, ["再対戦", "ロビーへ戻る"]);
});

test("「ロビーへ戻る」が受け付けられた後、次の試合でもう一度押せる", async () => {
  const { createReturnGate } = await load("match-result-actions-model.ts");
  // サーバーが実際に返す「受け付けた命令の名前」を使う。
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  const room = createRoom(state);
  room.bindRoundDriver({ after: () => () => {}, playRound() {} });
  const messages: RoomMessage[] = [];
  const connection = room.connect((message) => messages.push(message));
  const send = (value: Record<string, unknown>) =>
    connection.receive(JSON.stringify({ ...value, roundId: state.round.id }));
  send({ type: "join", token: hostToken });
  send({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  send({ type: "gameReady", transitionId: 1 });

  const gate = createReturnGate();
  let sent = 0;
  const press = () =>
    gate.request(() => {
      sent++;
      send({ type: "returnToFloor", transitionId: 1 });
      return true;
    });
  press();
  press();
  assert.equal(sent, 1, "返事を待つ間は、二重に送らない");
  const reply = messages.at(-1);
  assert.equal(state.floor?.phase, "floor");
  gate.settle(reply?.type === "state" ? reply.accepted : undefined);
  press();
  assert.equal(sent, 2);
});
