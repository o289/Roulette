// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { test, vi } from "vite-plus/test";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import type { GameViewProps, Lobby, SceneReport } from "../../src/game/game-client.ts";
import { IntegratedTableDemo } from "../../src/game/GameView.tsx";
import type { EnteredRoom } from "../../src/network/room-client.ts";
import { useScreenTest } from "./helpers/screen.ts";

// ゲームの画面の代わり。表示された時に決めた3Dの状況を知らせ、テストからも知らせられるようにする。
const game = vi.hoisted(() => ({
  report: {} as unknown,
  tell: (_report: unknown) => {},
}));
vi.mock("../../src/app/casino-game-screens.ts", () => {
  function FakeGame({ reportScene }: GameViewProps) {
    game.tell = (report) => reportScene(report as SceneReport);
    useEffect(() => reportScene(game.report as SceneReport), [reportScene]);
    return <p>ゲームの画面</p>;
  }
  // 描き直しのたびに別の部品にならないように、1つだけ作る。
  const client = { View: FakeGame };
  return { gameClient: () => client };
});

useScreenTest();

/** 本番の部屋と同じ形で、枠を開く。`show` で、サーバーから届いた状態を差し替える。 */
async function openShell() {
  let receive!: (message: RoomMessage) => void;
  const entry = {
    roomId: "ROOM42",
    connection: { send: () => true, close() {} },
    subscribe(onMessage: (message: RoomMessage) => void) {
      receive = onMessage;
      return () => {};
    },
  } as unknown as EnteredRoom;
  const floorReports: SceneReport[] = [];
  const lobby = {
    renderFloor: (_state: RoomSnapshot, _session: unknown, scene: SceneReport) => {
      floorReports.push(scene);
      return <p>カジノフロア</p>;
    },
  } as unknown as Lobby;
  await act(async () => {
    render(<IntegratedTableDemo entry={entry} lobby={lobby} />);
  });
  const show = (phase: string, transitionId: number) =>
    act(async () =>
      receive({
        type: "state",
        state: {
          round: { id: 1, phase: "open" },
          owner: "red",
          role: "host",
          room: { phase: "waiting" },
          floor: { phase, transitionId, targetGameId: phase === "floor" ? null : "roulette" },
        } as unknown as RoomSnapshot,
      }),
    );
  return { show, floorReports };
}

test("カジノフロアへ戻ると、3Dの準備完了は取り消される", async () => {
  game.report = { ready: true, failed: false };
  const shell = await openShell();
  await shell.show("transitioning", 1);
  await act(async () => game.tell({ ready: true, failed: false }));
  assert.equal(shell.floorReports.at(-1)!.ready, true);
  // 同じ移動の状態がもう一度届いても、準備完了は消えない。
  await shell.show("transitioning", 1);
  assert.equal(shell.floorReports.at(-1)!.ready, true);
  await shell.show("game", 1);
  await shell.show("floor", 1);
  assert.equal(shell.floorReports.at(-1)!.ready, false);
});

test("もう一度入り直し始めると、前の3Dのエラー画面が消える", async () => {
  const leaveFloor = () => {};
  game.report = { ready: false, failed: false, leaveFloor };
  const shell = await openShell();
  // 一度フロアにして、次の入り直しでゲームの画面が出るようにする。
  await shell.show("floor", 0);
  await shell.show("transitioning", 1);
  // 入り直しと同時に出たゲームの最初の知らせは、残らない(退出でサーバーへ送る内容を変えないため)。
  assert.equal(shell.floorReports.at(-1)!.leaveFloor, undefined);
  await act(async () =>
    game.tell({ ready: false, failed: true, errorScreen: "unavailable", leaveFloor }),
  );
  assert.ok(screen.getByRole("dialog", { name: "3D画面を表示できません" }));
  // フロアへ戻っても、エラー画面は残る。
  game.report = { ready: false, failed: false };
  await shell.show("floor", 1);
  assert.ok(screen.getByRole("dialog", { name: "3D画面を表示できません" }));
  assert.equal(shell.floorReports.at(-1)!.failed, false);
  assert.equal(shell.floorReports.at(-1)!.leaveFloor, undefined);
  await shell.show("transitioning", 2);
  assert.ok(!screen.queryByRole("dialog"));
});
