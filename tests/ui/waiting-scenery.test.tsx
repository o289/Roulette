// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { CASINO_FLOOR_GAMES } from "../../shared/casino-games.ts";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import type { Lobby } from "../../src/game/game-client.ts";
import { IntegratedTableDemo } from "../../src/game/GameView.tsx";
import type { EnteredRoom } from "../../src/network/room-client.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { useScreenTest } from "./helpers/screen.ts";

// 入れるゲームの待機画面(開始前の画面)で、部屋と台が描かれることを確かめる。
// 画面は本番のものを使い、3D画面だけを代わりにする。

/** SPLENDER と GRAND SEVEN の卓の3D画面が作られた時の引数。 */
const made = vi.hoisted(() => ({ splender: [] as unknown[][], grandSeven: [] as unknown[][] }));

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);
vi.mock("../../src/games/splender-roulette/table-scene.ts", async () => {
  const fake = await import("./helpers/fake-table-scene.ts");
  return {
    SplenderTableScene: class extends fake.SplenderTableScene {
      constructor(...args: unknown[]) {
        super();
        made.splender.push(args);
      }
    },
  };
});
vi.mock("../../src/games/grand-seven/scene/table-scene.ts", () => ({
  GrandSevenTableScene: class {
    readonly ready = Promise.resolve();
    constructor(...args: unknown[]) {
      made.grandSeven.push(args);
    }
    setView() {}
    play() {}
    stats() {
      return null;
    }
    dispose() {}
  },
}));

useScreenTest();

beforeEach(() => {
  tableScene.reset();
  made.splender.length = 0;
  made.grandSeven.length = 0;
});

/** 本番の部屋と同じ形で枠を開き、そのゲームの待機画面を出す。 */
async function openWaiting(gameId: string) {
  let receive!: (message: RoomMessage) => void;
  const entry = {
    roomId: "ROOM42",
    connection: { send: () => true, close() {} },
    subscribe(onMessage: (message: RoomMessage) => void) {
      receive = onMessage;
      return () => {};
    },
  } as unknown as EnteredRoom;
  const lobby = {
    roomId: "ROOM42",
    inviteUrl: "",
    leaveError: false,
    onInvite() {},
    onLeave() {},
    renderFloor: () => null,
  } as unknown as Lobby;
  await act(async () => void render(<IntegratedTableDemo entry={entry} lobby={lobby} />));
  await act(async () =>
    receive({
      type: "state",
      state: {
        owner: "red",
        role: "host",
        host: "red",
        players: ["red", "blue"],
        round: { id: 1, phase: "open" },
        wheel: null,
        settlement: null,
        bets: [],
        held: { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 },
        room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
        floor: {
          phase: "game",
          transitionId: 1,
          targetGameId: gameId,
          status: "ready",
          required: [],
          ready: [],
        },
      } as unknown as RoomSnapshot,
    }),
  );
  assert.ok(screen.getByRole("button", { name: "ゲーム開始" }), "待機画面が出ていない");
}

/**
 * ゲームごとの、待機画面の部屋と台の確認。入れるゲームを足したら、ここにも足す。
 * テストはこの一覧から作るので、載せた確認は必ず実行される。
 */
const waitingChecks: { game: string; name: string; check(): Promise<void> }[] = [
  {
    game: "roulette",
    name: "ROULETTE の待機画面では、卓の3D画面を作る",
    async check() {
      await openWaiting("roulette");
      assert.equal(tableScene.instances.length, 1, "卓の3D画面を作っていない");
    },
  },
  {
    game: "splender-roulette",
    name: "SPLENDER ROULETTE の待機画面では、部屋つきの卓の3D画面を作る",
    async check() {
      await openWaiting("splender-roulette");
      assert.equal(made.splender.length, 1, "卓の3D画面を作っていない");
      // 5番目の引数が、部屋つきで作る指定。
      assert.equal(made.splender[0]![4], true, "部屋なしで卓を作っている");
    },
  },
  {
    game: "grand-seven",
    name: "GRAND SEVEN の待機画面では、卓の3D画面を作る",
    async check() {
      await openWaiting("grand-seven");
      assert.equal(made.grandSeven.length, 1, "卓の3D画面を作っていない");
    },
  },
];

test("入れるゲームは全部、待機画面の部屋と台の確認に載っている", () => {
  const listed = new Set(waitingChecks.map(({ game }) => game));
  const missing = CASINO_FLOOR_GAMES.filter((game) => game.enterable)
    .map((game) => game.id)
    .filter((id) => !listed.has(id));
  assert.deepEqual(missing, [], "待機画面の確認がないゲームがある");
});

for (const { name, check } of waitingChecks) test(name, check);
