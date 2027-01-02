// BET受付中の画面で、順位表や中央の表示が、BET盤とチップ置き場を隠さないことを確かめる。
// 本番の画面の部品とCSSを、本物のブラウザで描いて測る。部屋と3Dは使わない。
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser/context";
import { CHIP_OWNERS, type ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type { RoomSession } from "../../src/game/use-room-session.ts";
import { RouletteGame } from "../../src/games/roulette/roulette-game.tsx";
import "../../src/styles/style.css";
import { rouletteLink } from "../ui/helpers/roulette-link.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("../ui/helpers/fake-integrated-scene.ts"),
);

afterEach(() => {
  cleanup();
  document.getElementById("root")?.remove();
});

/** 測る画面の大きさ。 */
const SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];

/**
 * BET盤に寄った視点で、盤面とディーラーのチップ置き場が、画面の上で占める範囲。
 * 横長の画面では、カメラの縦の見える範囲が固定なので、画面の高さに比例し、横は中央に揃う。
 * 1280×720 の画面を撮って測った値(x=320〜958、y=63〜478)を、高さに対する割合にしている。
 */
function betBoardArea({ width, height }: { width: number; height: number }) {
  return {
    left: width / 2 - height * 0.444,
    right: width / 2 + height * 0.442,
    top: height * 0.0875,
    bottom: height * 0.665,
  };
}

type Box = { left: number; right: number; top: number; bottom: number };
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** 順位表が最も長くなる、6人の部屋。 */
function room(competition: Record<string, unknown>, changes: Record<string, unknown> = {}) {
  const owners = (Object.keys(CHIP_OWNERS) as ChipOwner[]).slice(0, 6);
  const player = {
    confirmed: false,
    eliminated: false,
    assets: 1_000_000,
    totalBet: 0,
    stake: 0,
    autoBet: 0,
  };
  const standings = owners.map((owner, index) => ({
    owner,
    rank: index + 1,
    assets: 1_000_000 - index * 1000,
    eliminated: false,
  }));
  return {
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    owner: "red",
    held: { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 },
    role: "host",
    players: owners,
    room: { phase: "playing", settings: DEFAULT_GAME_SETTINGS },
    deathmatch: {
      roundNumber: 1,
      minimumBet: 100,
      nextMinimumBet: 200,
      endsAt: null,
      players: Object.fromEntries(owners.map((owner) => [owner, player])),
      result: null,
      competition: { standings, ...competition },
    },
    ...changes,
  } as unknown as RoomSnapshot;
}

async function renderTable(snapshot: RoomSnapshot) {
  const link = rouletteLink(
    () => true,
    () => {},
  );
  const session = {
    entry: { roomId: "ABC123", connectDedicated: link.connect },
    room: link.split(snapshot).common,
    roomStatus: "",
    setRoomStatus: vi.fn(),
    roomPending: false,
    chipLimited: false,
    replaced: false,
    returnGate: { request: vi.fn(), reset: vi.fn(), settle: vi.fn() },
    connection: { current: { abortMatch: vi.fn() } },
    listen: () => () => {},
    send: vi.fn(() => true),
  } as unknown as RoomSession;
  // 本番と同じ `#root` の中に描く。ないと画面の高さが合わず、下寄せの表示の位置がずれる。
  const root = document.body.appendChild(
    Object.assign(document.createElement("div"), { id: "root" }),
  );
  render(
    <main className="integrated-demo">
      <RouletteGame session={session} reportScene={vi.fn()} memory={{}} />
    </main>,
    { container: root },
  );
  await link.deliver(link.split(snapshot).table);
}

/** 画面に出て、大きさを持った要素を返す。 */
async function shown(selector: string): Promise<Element> {
  await expect
    .poll(() => document.querySelector(selector)?.getBoundingClientRect().width)
    .toBeTruthy();
  return document.querySelector(selector)!;
}

async function expectClearOfBetBoard(selectors: string[]) {
  for (const size of SIZES) {
    await page.viewport(size.width, size.height);
    expect([window.innerWidth, window.innerHeight]).toEqual([size.width, size.height]);
    const screen = await shown(".integrated-demo");
    expect(screen.getBoundingClientRect().height, "画面の高さが本番と違う").toBe(size.height);
    for (const selector of selectors) {
      const box = (await shown(selector)).getBoundingClientRect();
      expect(
        overlaps(box, betBoardArea(size)),
        `${selector} ${JSON.stringify(box)} が BET盤にかかっている`,
      ).toBe(false);
    }
  }
}

const JEWELS = { count: 3, target: 6 };

test("SIMPLE: BET受付中の表示が、BET盤にかからない", async () => {
  await renderTable(room({}));
  await expectClearOfBetBoard([".ranked-leaderboard"]);
  expect(document.querySelectorAll(".ranked-leaderboard li")).toHaveLength(6);
});

test("JEWEL RACE: BET受付中の表示が、BET盤にかからない", async () => {
  await renderTable(room({ jewels: JEWELS }));
  await expectClearOfBetBoard([".ranked-leaderboard", ".jewel-counter"]);
});

test("TARGET RACE: BET受付中の表示が、BET盤にかからない", async () => {
  await renderTable(room({ targetAssets: 2_000_000 }));
  await expectClearOfBetBoard([".ranked-leaderboard", ".target-race-goal"]);
});

test("BLUFF: BET受付中の順位表と、うそつきへの表示が、BET盤にもヘッダーにもかからない", async () => {
  await renderTable(room({}, { bluff: { stage: "betting", pocket: 17 } }));
  await expectClearOfBetBoard([".ranked-leaderboard", ".bluff-secret"]);
  for (const size of SIZES) {
    await page.viewport(size.width, size.height);
    const header = await shown(".integrated-feedback");
    expect(header.textContent).toMatch(/^卓 ABC123 · /);
    for (const selector of [".ranked-leaderboard", ".bluff-secret"]) {
      const box = (await shown(selector)).getBoundingClientRect();
      expect(
        overlaps(box, header.getBoundingClientRect()),
        `${selector} がヘッダーに重なっている`,
      ).toBe(false);
    }
  }
});
