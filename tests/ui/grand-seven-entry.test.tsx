// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, render } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import type { Lobby, SceneReport } from "../../src/game/game-client.ts";
import { IntegratedTableDemo } from "../../src/game/GameView.tsx";
import type { EnteredRoom } from "../../src/network/room-client.ts";
import { useScreenTest } from "./helpers/screen.ts";

// ほかのゲームの3Dを読み込まないように、画面の対応表は GRAND SEVEN の本物の画面だけにする。
vi.mock("../../src/app/casino-game-screens.ts", async () => {
  const { GrandSevenGame } = await import("../../src/games/grand-seven/room.tsx");
  const client = { View: GrandSevenGame };
  return { gameClient: () => client };
});
// 待機画面も3Dを作るので、テスト環境で作れない3D画面は代わりにする。
vi.mock(
  "../../src/games/grand-seven/presentation/grand-seven-stage.tsx",
  () => import("./helpers/fake-grand-seven-stage.tsx"),
);

useScreenTest();

test("地図から入室を始めると、StrictMode がなくても準備完了が枠に残る", async () => {
  let receive!: (message: RoomMessage) => void;
  const entry = {
    roomId: "ROOM42",
    connection: { send: () => true, close() {} },
    subscribe(onMessage: (message: RoomMessage) => void) {
      receive = onMessage;
      return () => {};
    },
  } as unknown as EnteredRoom;
  const reports: SceneReport[] = [];
  const lobby = {
    roomId: "ROOM42",
    inviteUrl: "",
    leaveError: false,
    onInvite() {},
    onLeave() {},
    renderFloor: (_state: RoomSnapshot, _session: unknown, scene: SceneReport) => {
      reports.push(scene);
      return <p>カジノフロア</p>;
    },
  } as unknown as Lobby;
  // テストの描画は StrictMode を使わないので、本番と同じく effect は1回だけ動く。
  await act(async () => void render(<IntegratedTableDemo entry={entry} lobby={lobby} />));
  const show = (phase: "floor" | "transitioning", transitionId: number) =>
    act(async () =>
      receive({
        type: "state",
        state: {
          owner: "red",
          role: "host",
          players: ["red"],
          round: { id: 1, phase: "open" },
          room: { phase: "waiting" },
          floor: {
            phase,
            transitionId,
            targetGameId: phase === "floor" ? null : "grand-seven",
            status: phase === "floor" ? "idle" : "loading",
            required: [],
            ready: [],
          },
        } as unknown as RoomSnapshot,
      }),
    );
  await show("floor", 0);
  await show("transitioning", 1);
  assert.equal(reports.at(-1)!.ready, true);
  assert.equal(reports.at(-1)!.failed, false);
  assert.equal(typeof reports.at(-1)!.leaveFloor, "function");
});
