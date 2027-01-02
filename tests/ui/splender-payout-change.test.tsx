// @vitest-environment jsdom
// 仕様テスト(Issue #218)。行動代がタダになる手番の表示、獲得量、SPLENDER の倍率の表示を固定する。
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, afterEach, test, vi } from "vite-plus/test";
import { TableControls } from "../../src/games/roulette/table-controls.tsx";
import { SPLENDER_SCENARIOS } from "../../src/app/dev-lab/splender-scenarios.ts";
import { matchView } from "../../server/core/games/splender-roulette/state.ts";
import { boardBets, getBoardBet } from "../../shared/games/common/board/board-model.ts";
import { makeDenominations } from "../../shared/games/common/state/roulette-settlement.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type {
  SplenderPublicState,
  SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { SplenderRoomGame } from "../../src/games/splender-roulette/splender-live.tsx";
import { BetGuide } from "../../src/games/common/presentation/bet-guide.tsx";
import { BetOutcomePanel } from "../../src/games/common/presentation/bet-outcome/bet-outcome-panel.tsx";
import { SplenderTableScene } from "./helpers/fake-table-scene.ts";
import { useScreenTest } from "./helpers/screen.ts";

/** 3D卓が、指している賭け先を画面へ知らせる口。jsdom では指せないので、テストから呼ぶ。 */
const board = vi.hoisted(() => ({ point: (_bet: unknown) => {} }));
vi.mock("../../src/games/splender-roulette/table-scene.ts", async () => {
  const fake = await import("./helpers/fake-table-scene.ts");
  return {
    SplenderTableScene: class extends fake.SplenderTableScene {
      constructor(...args: unknown[]) {
        super();
        board.point = args[3] as typeof board.point;
      }
    },
  };
});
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

/** 3D卓の上で押した場所にある物。jsdom では3Dを描けないので、テストで決める。 */
let picked: unknown;
const fakeScene = SplenderTableScene.prototype as unknown as { pick?: () => unknown };
beforeEach(() => {
  picked = undefined;
  fakeScene.pick = () => picked;
  // jsdom には canvas の描画がない。BETガイドの盤の図は、描かない。
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  delete fakeScene.pick;
});

const receive = (reply: SplenderReply) => act(async () => server.reply(reply));

async function openGame(state: SplenderPublicState) {
  const view = render(
    <SplenderRoomGame
      roomId="ROOM42"
      owner="red"
      host
      token="token"
      commonRoom={
        {
          owner: "red",
          role: "host",
          players: ["red", "blue"],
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
  );
  await receive({ type: "state", state });
  return view;
}

const BLACK = boardBets("jewelry").find((bet) => bet.label === "BLACK")!.id;
const BLACK_POCKET = 2;
const RED_POCKET = 1;

/** 自分の手番(予約カード3枚、コイン 10,000)。 */
const choosing = () =>
  matchView(
    SPLENDER_SCENARIOS.find(({ name }) => name === "予約済み")!.create(),
    "red",
    "red",
    Date.now(),
  );
const coinBet = (betId: string, amount: number) => ({
  id: "bet",
  owner: "red" as const,
  betId,
  asset: "coin" as const,
  amount,
  values: makeDenominations(amount),
});
/** 黒に `amount` コインを賭けた後の、自分の手番。 */
const afterBlackBet = (amount: number, pocket = BLACK_POCKET): SplenderPublicState => ({
  ...choosing(),
  pocket,
  bets: [coinBet(BLACK, amount)],
});

/** 3D卓の上の物を押して、行動のパネルを開く。 */
async function pressTable(container: HTMLElement, target: unknown) {
  picked = target;
  await act(async () => {
    fireEvent.pointerDown(container.querySelector(".splender-table-stage")!, { button: 0 });
  });
}
const panel = (name: string) => screen.getByRole("region", { name });
const text = (element: HTMLElement) => element.textContent ?? "";
const notice = (limit: string) => new RegExp(`${limit} コインまでの行動が無料`);

test("タダになる手番では、行動の画面に「N コインまでの行動が無料」と表示される", async () => {
  await openGame(afterBlackBet(1500));
  assert.match(text(document.body), notice("1,?500"));
});

test("当たっていない手番と、賭けている間は、無料と表示されない", async () => {
  await openGame(afterBlackBet(1500, RED_POCKET));
  assert.doesNotMatch(text(document.body), /無料/);
  await receive({
    type: "state",
    state: { ...afterBlackBet(1500), phase: "betting", active: null, pocket: null },
  });
  assert.doesNotMatch(text(document.body), /無料/);
});

test("他の人の当たり、宝石の当たり、戻りが増えない賭けでは、無料と表示されない", async () => {
  const blueHit = { ...coinBet(BLACK, 1500), owner: "blue" as const };
  const redMiss = { ...coinBet(`straight:${RED_POCKET}`, 1500), id: "miss" };
  const gemHit = { id: "gem", owner: "red" as const, betId: BLACK, asset: "ruby" as const };
  const red = boardBets("jewelry").find((bet) => bet.label === "RED")!.id;
  const cases: Array<[string, number, SplenderPublicState["bets"]]> = [
    ["青だけが当たり、赤はBETなし", BLACK_POCKET, [blueHit]],
    ["青だけが当たり、赤は外れ", BLACK_POCKET, [blueHit, redMiss]],
    ["赤が宝石で当たり", BLACK_POCKET, [{ ...gemHit, amount: 1500 }]],
    [
      "赤が、赤と黒に同額",
      RED_POCKET,
      [coinBet(BLACK, 1500), { ...coinBet(red, 1500), id: "red-side" }],
    ],
  ];
  await openGame(choosing());
  for (const [name, pocket, bets] of cases) {
    await receive({ type: "state", state: { ...choosing(), pocket, bets } });
    assert.doesNotMatch(text(document.body), /無料/, name);
  }
});

test("タダになる手番のカード購入は、購入後の残高が減らずに表示される", async () => {
  const state = afterBlackBet(500);
  const { container } = await openGame(state);
  await pressTable(container, { card: state.market[0]![0] });
  assert.match(text(panel("カードを購入・予約")), /購入後の残高\s*10,000/);
});

test("タダになる手番の山札の予約は、予約後の残高が減らずに表示される", async () => {
  const { container } = await openGame(afterBlackBet(750));
  await pressTable(container, { deck: 1 });
  assert.match(text(panel("山札を予約")), /予約後の残高\s*10,000/);
});

test("タダになる手番の割引の強化は、強化後の所持コインが減らずに表示される", async () => {
  await openGame(afterBlackBet(7500));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^割引強化/ })));
  assert.match(text(panel("割引強化")), /所持コイン\s*10,000 → 10,000/);
});

test("タダになる手番の宝石獲得は、費用が「無料」と表示され、残高は減らない", async () => {
  const { container } = await openGame(afterBlackBet(250));
  await pressTable(container, { gem: "ruby" });
  const gems = panel("宝石獲得");
  assert.match(text(gems), /費用\s*無料/);
  assert.match(text(gems), /獲得後の残高\s*10,000/);
  assert.doesNotMatch(text(gems), /250\s*コイン/);
});

test("宝石獲得の画面は、異なる3色を各10個、同じ色を20個と表示する", async () => {
  const { container } = await openGame(choosing());
  await pressTable(container, { gem: "ruby" });
  const gems = panel("宝石獲得");
  assert.ok(within(gems).getByRole("button", { name: "異なる3色を各10個" }));
  assert.match(text(gems), /×10・1色目/);
  fireEvent.click(within(gems).getByRole("button", { name: "同じ色を20個" }));
  fireEvent.click(within(gems).getByRole("button", { name: "ルビー" }));
  assert.match(text(gems), /×20/);
});

test("タダになる手番では、N 以下の購入費と予約費が「無料」と表示される", async () => {
  const state = afterBlackBet(1500);
  const { container } = await openGame(state);
  await pressTable(container, { card: state.market[0]![0] });
  const market = panel("カードを購入・予約");
  assert.match(text(market), /購入費\s*無料/);
  assert.match(text(market), /予約する ・ 無料/);
});

test("タダになる手番でも、N を超える費用は金額のまま表示される", async () => {
  const state = afterBlackBet(500);
  const { container } = await openGame(state);
  await pressTable(container, { card: state.market[0]![0] });
  const market = panel("カードを購入・予約");
  assert.match(text(market), /購入費\s*無料/);
  assert.match(text(market), /予約する ・ 750 コイン/);
});

test("タダになる手番では、山札の予約費が「無料」と表示される", async () => {
  const { container } = await openGame(afterBlackBet(750));
  await pressTable(container, { deck: 1 });
  assert.match(text(panel("山札を予約")), /予約費\(Lv1\)\s*無料/);
});

test("タダになる手番では、割引の強化の費用が「無料」と表示される", async () => {
  await openGame(afterBlackBet(7500));
  const upgrade = screen.getByRole("button", { name: /^割引強化/ });
  assert.match(text(upgrade), /無料/);
  await act(async () => void fireEvent.click(upgrade));
  assert.match(text(panel("割引強化")), /無料で強化する|強化する\s*[・(]?\s*無料/);
});

/** BET受付中の画面で、BETガイドを開く。 */
async function openGuide() {
  await openGame({ ...choosing(), phase: "betting", active: null });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "BETガイド" })));
  return screen.getByRole("dialog", { name: "BET GUIDE" });
}
const select = (guide: HTMLElement, name: string) =>
  fireEvent.click(within(guide).getByRole("button", { name }));

test("SPLENDERのBETガイドは、全宝石BETを受取6倍、宝石1点を受取36倍と説明する", async () => {
  const guide = await openGuide();
  const detail = () => text(within(guide).getByRole("article"));
  select(guide, "全宝石BET");
  assert.match(detail(), /受取倍率\s*6倍/);
  assert.match(detail(), /元金込み6倍/);
  assert.doesNotMatch(detail(), /20倍|21倍/);
  select(guide, "ストレート");
  assert.doesNotMatch(detail(), /54倍/);
  assert.match(detail(), /元金込み36倍/);
  select(guide, "Ruby");
  assert.match(detail(), /受取倍率\s*36倍/);
  assert.match(detail(), /3,600/);
});

test("SPLENDERのBETガイドに、行動代がタダになる条件が書かれている", async () => {
  const guide = await openGuide();
  const rule = within(guide)
    .getAllByRole("listitem")
    .map(text)
    .find((item) => /タダ|無料/.test(item));
  assert.ok(rule, "タダになる条件の説明がない");
  assert.match(rule, /コイン/);
  assert.match(rule, /当た/);
  assert.match(rule, /戻るコイン.*賭けた.*合計より多い/);
  assert.match(rule, /当たったマスに置いた.*合計以下の行動代/);
});

test("SPLENDERの当たり目は、全宝石BETを6倍、宝石1点を36倍と表示する", async () => {
  for (const [betId, multiplier] of [
    ["all-jewels", "6倍"],
    ["straight:38", "36倍"],
  ] as const) {
    const view = await openGame({
      ...choosing(),
      phase: "spinning",
      active: null,
      bets: [coinBet(betId, 100)],
    });
    assert.match(text(panel("当たり目")), new RegExp(`\\(${multiplier}\\)`));
    view.unmount();
  }
});

test("SPLENDERのBETの画面は、指した全宝石を5:1、宝石1点を35:1と表示する", async () => {
  await openGame({ ...choosing(), phase: "betting", active: null });
  for (const [betId, ratio] of [
    ["all-jewels", "5:1"],
    ["straight:38", "35:1"],
  ] as const) {
    await act(async () => board.point(getBoardBet(betId, "jewelry")));
    const controls = screen.getByRole("region", { name: "BETチップ" });
    assert.match(text(controls), new RegExp(`numbers · ${ratio}`));
  }
});

test("ROULETTEのBETの画面は、指した全宝石を20:1、宝石1点を53:1と表示する", () => {
  for (const [betId, ratio] of [
    ["all-jewels", "20:1"],
    ["straight:38", "53:1"],
  ] as const) {
    const props = {
      session: { room: null, roomPending: false, chipLimited: false },
      bet: { open: true, dragging: false, round: { wallets: { red: { selected: [] } } } },
      input: {},
      camera: { hideBetControls: false },
      hover: getBoardBet(betId, "jewelry"),
      owner: "red",
      held: { 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 0 },
      bets: [],
      betInputReady: true,
      exchangeAvailable: false,
      controlsShown: true,
    } as unknown as ComponentProps<typeof TableControls>;
    const view = render(<TableControls {...props} />);
    assert.match(view.container.textContent!, new RegExp(`numbers · ${ratio}`));
    view.unmount();
  }
});

test("ROULETTEのBETガイドと当たり目は、全宝石BETが受取21倍、宝石1点が受取54倍のまま", () => {
  render(<BetGuide variant="jewelry" onClose={() => {}} />);
  const guide = screen.getByRole("dialog", { name: "BET GUIDE" });
  const detail = () => text(within(guide).getByRole("article"));
  select(guide, "全宝石BET");
  assert.match(detail(), /受取倍率\s*21倍/);
  select(guide, "ストレート");
  select(guide, "Ruby");
  assert.match(detail(), /受取倍率\s*54倍/);
  for (const [betId, multiplier] of [
    ["all-jewels", "21倍"],
    ["straight:38", "54倍"],
  ] as const) {
    const view = render(
      <BetOutcomePanel
        bets={[{ id: "chip", owner: "red", betId, amount: 100 }]}
        owner="red"
        variant="jewelry"
      />,
    );
    assert.match(view.container.textContent!, new RegExp(`\\(${multiplier}\\)`));
    view.unmount();
  }
});
