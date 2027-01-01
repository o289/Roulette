// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type {
  SplenderPublicState,
  SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import DevLab from "../../src/app/routes/dev-lab.tsx";
import type { Lobby } from "../../src/game/game-client.ts";
import { IntegratedTableDemo } from "../../src/game/GameView.tsx";
import type { EnteredRoom } from "../../src/network/room-client.ts";
import { createLocalSplenderRoom } from "../../src/network/local-splender-room.ts";
import { browserScheduler } from "../../src/network/local-room.ts";
import { useScreenTest } from "./helpers/screen.ts";

// 画面は本番のものを使い、3D画面と専用の試合の接続だけを代わりにして、
// 卓の3D画面がどの景色で作られるかを確かめる。

/** 作られた SPLENDER の卓の3D画面。 */
const made = vi.hoisted(() => [] as { args: unknown[]; disposed: boolean }[]);
/** 専用の試合の接続から、画面へ状態を届ける。 */
const match = vi.hoisted(() => ({ receive: null as ((reply: unknown) => void) | null }));

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);
vi.mock("../../src/games/splender-roulette/table-scene.ts", async () => {
  const fake = await import("./helpers/fake-table-scene.ts");
  return {
    SplenderTableScene: class extends fake.SplenderTableScene {
      private record: { args: unknown[]; disposed: boolean };
      constructor(...args: unknown[]) {
        super();
        this.record = { args, disposed: false };
        made.push(this.record);
      }
      dispose() {
        this.record.disposed = true;
      }
    },
  };
});
vi.mock("../../src/network/splender-client.ts", () => ({
  connectSplenderSession: (
    _roomId: string,
    _name: string,
    _token: string,
    onMessage: (reply: unknown) => void,
  ) => {
    match.receive = onMessage;
    return { send: () => true, close() {} };
  },
}));

useScreenTest();

beforeEach(() => {
  made.length = 0;
  match.receive = null;
  sessionStorage.setItem("roulette-room:ROOM42", "secret");
  // 時計だけを偽物にして、画面の待ち合わせは本物の時間で動かす。
  vi.useFakeTimers({ toFake: ["Date"] });
  return () => {
    vi.useRealTimers();
    sessionStorage.clear();
  };
});

/** 端末の時計を、その時刻にする。 */
const setClock = (hour: number) => vi.setSystemTime(new Date(2027, 0, 1, hour, 0));
/** 卓の3D画面の7番目の引数が、景色の指定。 */
const areas = (from = 0) => made.slice(from).map(({ args }) => args[6]);

type Floor = { phase: "game" | "floor"; transitionId: number; started?: boolean };

/** 本番の部屋と同じ形で枠を開く。部屋の状態は、返す `show` で届ける。 */
async function openRoom() {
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
  const show = (floor: Floor) =>
    act(async () =>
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
            targetGameId: floor.phase === "game" ? "splender-roulette" : null,
            status: floor.phase === "game" ? "ready" : "idle",
            required: [],
            ready: [],
            ...floor,
          },
        } as unknown as RoomSnapshot,
      }),
    );
  return { show };
}

type Show = Awaited<ReturnType<typeof openRoom>>["show"];

/** SPLENDER を選んで、待機画面を出す。 */
async function selectSplender(show: Show, transitionId = 1) {
  await show({ phase: "game", transitionId });
  assert.ok(screen.getByRole("button", { name: "ゲーム開始" }), "待機画面が出ていない");
}

/** 部屋の枠を開いて、SPLENDER の待機画面を出す。 */
async function enterRoom() {
  const room = await openRoom();
  await selectSplender(room.show);
  return room;
}

test("6:00・17:00・19:00に部屋へ入ると、待機画面の卓は、それぞれ昼・夕暮れ・夜の景色で作る", async () => {
  for (const [hour, area] of [
    [6, "day"],
    [17, "dusk"],
    [19, "night"],
  ] as const) {
    cleanup();
    made.length = 0;
    setClock(hour);
    await enterRoom();
    assert.deepEqual(areas(), [area], `${hour}:00 の景色`);
    assert.equal(made[0]!.args[4], true, "部屋なしで卓を作っている");
  }
});

/** 部屋に入る時刻と、その後の時刻と、部屋にいる間の景色。 */
const STAYS = [
  [6, 19, "day"],
  [19, 6, "night"],
] as const;

test("部屋にいる間は、時刻が変わってからゲーム選択に戻って選び直しても、同じ景色で作る", async () => {
  for (const [entered, later, area] of STAYS) {
    cleanup();
    made.length = 0;
    setClock(entered);
    const { show } = await enterRoom();
    setClock(later);
    await show({ phase: "floor", transitionId: 2 });
    assert.equal(made[0]!.disposed, true, "ゲーム選択に戻っていない");
    await show({ phase: "game", transitionId: 3 });
    assert.deepEqual(areas(), [area, area], `${entered}:00 に入った部屋`);
  }
});

test("部屋に入った後、時刻が変わってから初めてSPLENDERを選んでも、部屋に入った時の景色で作る", async () => {
  setClock(19);
  const { show } = await openRoom();
  await show({ phase: "floor", transitionId: 1 });
  assert.equal(made.length, 0, "選ぶ前に SPLENDER の卓を作っている");
  setClock(6);
  await selectSplender(show, 2);
  assert.deepEqual(areas(), ["night"]);
});

test("試合が始まった後と再戦の卓も、部屋に入った時の景色で作る", async () => {
  const local = createLocalSplenderRoom(browserScheduler);
  const state: SplenderPublicState = local.view("red");
  local.dispose();
  const reply = (value: SplenderPublicState) =>
    act(async () => match.receive!({ type: "state", state: value } satisfies SplenderReply));

  for (const [entered, later, area] of STAYS) {
    cleanup();
    made.length = 0;
    match.receive = null;
    setClock(entered);
    const { show } = await enterRoom();

    setClock(later);
    await show({ phase: "game", transitionId: 1, started: true });
    assert.ok(match.receive, "専用の試合につないでいない");
    const beforeStart = made.length;
    await reply(state);
    assert.equal(made.length, beforeStart + 1, "試合の卓を作っていない");
    // 再戦すると、試合の番号が変わり、卓を作り直す。
    await reply({ ...state, gameId: "rematch" });
    assert.equal(made.length, beforeStart + 2, "再戦の卓を作っていない");
    assert.deepEqual([...new Set(areas())], [area], `${entered}:00 に入った部屋`);
  }
});

test("部屋に入り直すと、その時の時刻で景色を選び直す", async () => {
  setClock(6);
  await enterRoom();
  cleanup();
  setClock(19);
  await enterRoom();
  assert.deepEqual(areas(), ["day", "night"]);
});

const WAIT = { timeout: 20_000 };
const button = (name: string) => screen.findByRole("button", { name }, WAIT);
const tableCount = (count: number) =>
  vi.waitFor(() => assert.equal(made.length, count, "卓の3D画面の数"), WAIT);

test("開発画面で景色を選ぶと、その景色で卓を作り直す", async () => {
  setClock(12);
  render(<DevLab demo="splender-roulette" />);
  fireEvent.click(await button("シルクロードの商店街"));
  const night = await button("夜のランタン市");
  await vi.waitFor(() => assert.equal(areas().at(-1), "day"), WAIT);
  for (const [name, area] of [
    ["夜のランタン市", "night"],
    ["夕暮れの隊商宿", "dusk"],
    ["昼の市場通り", "day"],
  ] as const) {
    const before = made.length;
    fireEvent.click(name === "夜のランタン市" ? night : await button(name));
    await tableCount(before + 1);
    assert.equal(areas().at(-1), area, `「${name}」の景色`);
    assert.equal(made.at(-1)!.args[4], true, "部屋なしで卓を作っている");
    assert.equal(made.at(-2)!.disposed, true, "前の卓を閉じていない");
  }
});

test("開発画面の専用室は、開いた時の時刻の景色で作る", async () => {
  for (const [hour, area] of [
    [17, "dusk"],
    [19, "night"],
  ] as const) {
    cleanup();
    made.length = 0;
    setClock(hour);
    render(<DevLab demo="splender-roulette" />);
    fireEvent.click(await button("専用室"));
    await vi.waitFor(() => assert.ok(made.length > 0, "卓の3D画面を作っていない"), WAIT);
    assert.equal(areas().at(-1), area, `${hour}:00 に開いた専用室の景色`);
    assert.equal(made.at(-1)!.args[4], true, "部屋なしで卓を作っている");
  }
});
