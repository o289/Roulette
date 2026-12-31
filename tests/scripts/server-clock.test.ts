import assert from "node:assert/strict";
import { test, afterAll, afterEach, beforeAll } from "vite-plus/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer, type ViteDevServer } from "vite";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import type { RoomMessage } from "../../shared/protocol.ts";

let vite: ViteDevServer;
// 画面の部品と同じ読み込み方で取り出し、時刻の補正を共有する。
let clock: typeof import("../../src/network/server-clock.ts");
beforeAll(async () => {
  vite = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
  clock = (await vite.ssrLoadModule("/src/network/server-clock.ts")) as typeof clock;
});
afterAll(() => vite.close());
afterEach(() => clock.resetServerClock());

async function countdown(endsAt: number) {
  const { MatchCountdown } = await vite.ssrLoadModule(
    "/src/games/common/presentation/match-countdown.tsx",
  );
  return renderToStaticMarkup(createElement(MatchCountdown, { endsAt }));
}

for (const [name, skew] of [
  ["進んで", 60_000],
  ["遅れて", -60_000],
] as const)
  test(`端末の時計が60秒${name}いても、BET受付の残り秒数が正しい`, async () => {
    const serverTime = Date.now() - skew;
    clock.syncServerClock(serverTime);
    assert.match(await countdown(serverTime + 20_000), />20 秒</);
  });

test("端末の時計が40秒進んでいても、最終結果がすぐ閉じない", async () => {
  const serverTime = Date.now() - 40_000;
  clock.syncServerClock(serverTime);
  const { MatchResultActions } = await vite.ssrLoadModule(
    "/src/games/common/presentation/match-result-actions.tsx",
  );
  const markup = renderToStaticMarkup(
    createElement(MatchResultActions, {
      isHost: true,
      resultsAt: serverTime,
      onReturnToWaiting: () => {},
    }),
  );
  assert.match(markup, /ロビーに戻るまで 30 秒/);
});

test("ROULETTEのサーバーが送る状態に、サーバーの時刻が入る", () => {
  const token = "11111111-1111-4111-8111-111111111111";
  const room = createRoom(createWaitingRoomState(token), undefined, { now: () => 12_345 });
  const messages: RoomMessage[] = [];
  room
    .connect(
      (message) => messages.push(message),
      () => {},
    )
    .receive(JSON.stringify({ type: "join", token }));
  const joined = messages.at(-1);
  assert.equal(joined?.type, "joined");
  assert.equal(joined.state.serverTime, 12_345);
});

test("サーバーの時刻を受け取る前は、端末の時刻を使う", async () => {
  assert.match(await countdown(Date.now() + 20_000), />20 秒</);
});
