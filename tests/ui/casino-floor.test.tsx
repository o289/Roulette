// @vitest-environment jsdom
import assert from "node:assert/strict";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { openFloor } from "./helpers/casino-floor.tsx";
import { useScreenTest } from "./helpers/screen.ts";

// 今のフロアは3Dなので、jsdom では、読み込みと移動がすぐ終わる代わりの部品を使う。
vi.mock("../../src/features/lobby/casino-floor-scene.ts", () => ({
  CasinoFloorScene: class {
    async load() {}
    async moveTo() {}
    setLocation() {}
    setNavigationActions() {}
    projectSign() {
      return undefined;
    }
    dispose() {}
  },
}));

useScreenTest();

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test("ゲームの画面の準備ができたら、準備完了を送る", async () => {
  const { send } = await openFloor({
    floor: { phase: "transitioning", transitionId: 3, targetGameId: "roulette", status: "loading" },
    sceneReady: true,
  });
  await vi.waitFor(() =>
    assert.deepEqual(send.mock.calls, [[{ type: "gameReady", transitionId: 3 }]]),
  );
});

const FAILED = { transitionId: 3, targetGameId: "roulette", status: "failed" } as const;

test("入室に失敗した時、ホストは再試行でき、参加者は待つ表示になる", async () => {
  const host = await openFloor({ floor: FAILED });
  click("再試行");
  assert.deepEqual(host.send.mock.calls, [
    [{ type: "enterGame", gameId: "roulette", transitionId: 4 }],
  ]);
  cleanup();
  await openFloor({ floor: FAILED, host: false });
  assert.ok(screen.getByText("ホストの再試行を待っています"));
  assert.equal(screen.queryByRole("button", { name: "再試行" }), null);
});

test("ルーム情報を開くと、招待リンクのコピーと退出ができる", async () => {
  const { onInvite, onLeave } = await openFloor();
  click("ルーム情報");
  click("招待リンクをコピー");
  assert.equal(onInvite.mock.calls.length, 1);
  click("閉じる");
  click("退出");
  assert.equal(onLeave.mock.calls.length, 1);
});
