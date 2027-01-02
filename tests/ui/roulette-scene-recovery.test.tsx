// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, render } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import { RouletteGame } from "../../src/games/roulette/roulette-game.tsx";
import type { RoomSession } from "../../src/game/use-room-session.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { rouletteLink } from "./helpers/roulette-link.ts";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useScreenTest();
beforeEach(() => tableScene.reset());

const roomState = (transitionId: number) =>
  ({
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    owner: "red",
    held: { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 },
    role: "host",
    players: ["red", "blue"],
    room: { phase: "playing", settings: DEFAULT_GAME_SETTINGS },
    floor: { phase: "transitioning", transitionId, targetGameId: "roulette" },
  }) as unknown as RoomSnapshot;

/** ROULETTE の画面を開く。`enterAgain` で、フロアからもう一度入り直す。 */
async function openTable() {
  const reportScene = vi.fn();
  const link = rouletteLink(
    () => true,
    () => {},
  );
  const fixed = {
    entry: { roomId: "ABC123", connectDedicated: link.connect },
    roomStatus: "",
    setRoomStatus: vi.fn(),
    roomPending: false,
    chipLimited: false,
    connection: { current: null },
    listen: () => () => {},
    send: vi.fn(() => true),
  };
  const element = (transitionId: number) => (
    <RouletteGame
      session={
        { ...fixed, room: link.split(roomState(transitionId)).common } as unknown as RoomSession
      }
      reportScene={reportScene}
      memory={{}}
    />
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(element(1));
  });
  await link.deliver(link.split(roomState(1)).table);
  return {
    report: () => reportScene.mock.calls.at(-1)![0],
    enterAgain: (transitionId: number) => act(async () => view.rerender(element(transitionId))),
  };
}

test("3Dの準備に失敗した後で入り直すと、3Dを作り直す", async () => {
  tableScene.failing = true;
  const table = await openTable();
  await act(async () => {});
  assert.equal(table.report().failed, true);
  const first = tableScene.instances.length;
  // 同じ移動の状態がもう一度届いても、作り直さない。
  await table.enterAgain(1);
  assert.equal(tableScene.instances.length, first);
  assert.equal(table.report().failed, true);
  // 失敗したまま入り直すと、やり直しの回数が戻り、最初と同じ回数だけ試す。
  await table.enterAgain(2);
  assert.equal(tableScene.instances.length, first * 2);
  assert.equal(table.report().failed, true);
  tableScene.failing = false;
  await table.enterAgain(3);
  assert.equal(tableScene.instances.length, first * 2 + 1);
  assert.deepEqual(table.report(), { ready: true, failed: false, errorScreen: undefined });
  // 正常な時に入り直しても、作り直さない。
  await table.enterAgain(4);
  assert.equal(tableScene.instances.length, first * 2 + 1);
});

test("3Dの描画が中断すると案内が出て、戻ると消える", async () => {
  const table = await openTable();
  const canvas = tableScene.instances.at(-1)!.renderer.domElement;
  await act(async () => void canvas.dispatchEvent(new Event("webglcontextlost")));
  assert.equal(table.report().errorScreen, "interrupted");
  await act(async () => void canvas.dispatchEvent(new Event("webglcontextrestored")));
  assert.equal(table.report().errorScreen, undefined);
});
