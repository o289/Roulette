// @vitest-environment jsdom
// Issue #231: SPLENDER ROULETTE の額面ボタンと、賭け場所に重ねた時の内訳。
// 3D卓の代わりは、`pickBetStack(x, y)`(指している賭け場所を返す。ROULETTE の卓と同じ形)を持つ。
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { SPLENDER_SCENARIOS } from "../../src/app/dev-lab/splender-scenarios.ts";
import { matchView } from "../../server/core/games/splender-roulette/state.ts";
import { SplenderRoomGame } from "../../src/games/splender-roulette/splender-live.tsx";
import { getBoardBet } from "../../shared/games/common/board/board-model.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type {
  SplenderPublicState,
  SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { useScreenTest } from "./helpers/screen.ts";

const table = vi.hoisted(() => ({ bet: null as unknown }));
vi.mock("../../src/games/splender-roulette/table-scene.ts", () => ({
  SplenderTableScene: class {
    readonly ready = Promise.resolve();
    readonly renderer = { domElement: document.createElement("canvas") };
    constructor() {
      return new Proxy(this, {
        get: (target, key) => {
          if (key in target) return Reflect.get(target, key);
          if (key === "pickBetStack") return () => table.bet;
          if (key === "playSettlement") return () => new Promise(() => {});
          return () => (key === "setManualView" ? true : undefined);
        },
      });
    }
  },
}));
const server = vi.hoisted(() => ({ reply: (_reply: unknown) => {} }));
vi.mock("../../src/network/splender-client.ts", () => ({
  connectSplenderSession: (
    _roomId: string,
    _name: string,
    _token: string,
    onMessage: (reply: unknown) => void,
  ) => {
    server.reply = onMessage;
    return { send: () => true, close() {} };
  },
}));

useScreenTest();

beforeEach(() => {
  table.bet = null;
  document.elementFromPoint = () => null;
});

const receive = (reply: SplenderReply) => act(async () => server.reply(reply));

/** 6人の試合の画面を開き、状態を差し替える関数を返す。 */
async function openGame() {
  let container!: HTMLElement;
  await act(async () => {
    container = render(
      <SplenderRoomGame
        roomId="ROOM42"
        owner="red"
        host
        token="token"
        commonRoom={
          {
            owner: "red",
            role: "host",
            players: ["red"],
            floor: { phase: "game", started: true },
          } as unknown as RoomSnapshot
        }
        commonPending={false}
        commonFeedback=""
        sendCommon={() => true}
        onInvite={() => {}}
        onLeave={() => {}}
        onReturn={() => {}}
        inviteUrl="https://example.invalid/?room=ROOM42"
        leaveError={false}
      />,
    ).container;
  });
  const match = SPLENDER_SCENARIOS.find(({ name }) => name === "6人")!.create();
  const view = matchView(match, "red", "red", Date.now());
  const show = (over: Partial<SplenderPublicState>) =>
    receive({ type: "state", state: { ...view, ...over } });
  const hover = () =>
    act(async () => {
      fireEvent.pointerMove(container.querySelector(".splender-table-stage")!, {
        pointerType: "mouse",
        clientX: 100,
        clientY: 100,
      });
    });
  return { show, hover };
}

const BETS = [
  { id: "a", owner: "red", betId: "straight:1", asset: "coin", amount: 100, values: [100] },
  { id: "b", owner: "blue", betId: "straight:1", asset: "coin", amount: 5, values: [5] },
  { id: "c", owner: "green", betId: "straight:1", asset: "ruby", amount: 3 },
  { id: "d", owner: "black", betId: "straight:1", asset: "ruby", amount: 2 },
  { id: "e", owner: "purple", betId: "straight:1", asset: "sapphire", amount: 1 },
  { id: "f", owner: "gold", betId: "straight:2", asset: "coin", amount: 500, values: [500] },
] as SplenderPublicState["bets"];
const betting = { phase: "betting", bets: BETS, pocket: null } as const;
const tooltip = () => screen.queryByRole("tooltip");

test("SPLENDER で賭け場所に重ねると、プレイヤーごとの賭け金と宝石の個数が出る", async () => {
  const { show, hover } = await openGame();
  await show(betting);
  table.bet = getBoardBet("straight:1", "jewelry");
  await hover();
  const text = tooltip()?.textContent ?? "";
  assert.match(text, /Player 1\D*100/);
  assert.match(text, /Player 2\D*5/);
  assert.match(text, /Player 3[^P]*ルビー\D*3個/);
  assert.match(text, /Player 4[^P]*ルビー\D*2個/);
  assert.match(text, /Player 6[^P]*サファイア\D*1個/);
  assert.doesNotMatch(text, /Player 5/, "ほかの賭け場所の人は出ない");
  table.bet = null;
  await hover();
  assert.ok(!tooltip(), "賭け場所から外れると消える");
});

test("SPLENDER の内訳の合計は、コインと宝石の種類ごとに出る", async () => {
  const { show, hover } = await openGame();
  await show(betting);
  table.bet = getBoardBet("straight:1", "jewelry");
  await hover();
  const text = tooltip()?.textContent ?? "";
  assert.ok(text.includes("合計"));
  const totals = text.slice(text.indexOf("合計"));
  assert.match(totals, /105/);
  assert.match(totals, /ルビー\D*5個/);
  assert.match(totals, /サファイア\D*1個/);
  assert.doesNotMatch(text, /111|6個/, "種類をまたいで足さない");
});

test("SPLENDER の内訳は、回転中と精算中は出ない", async () => {
  const { show, hover } = await openGame();
  await show(betting);
  table.bet = getBoardBet("straight:1", "jewelry");
  await hover();
  assert.ok(tooltip(), "受付中は出る");
  await show({ phase: "spinning", bets: BETS, pocket: null });
  assert.ok(!tooltip(), "回転中は、出ていた内訳が消える");
  await hover();
  assert.ok(!tooltip(), "回転中は重ねても出ない");
  await show({ phase: "payout", bets: BETS, pocket: 1 });
  await hover();
  assert.ok(!tooltip(), "精算中は出ない");
});

test("SPLENDER と GRAND SEVEN の額面ボタンに2.5は出ない(SPLENDER)", async () => {
  const { show } = await openGame();
  await show(betting);
  assert.deepEqual(
    screen
      .getAllByRole("button")
      .map((element) => element.getAttribute("aria-label") ?? "")
      .filter((name) => name.endsWith("のコインを追加")),
    ["5", "10", "25", "100", "500", "1,000"].map((value) => `${value}のコインを追加`),
  );
});
