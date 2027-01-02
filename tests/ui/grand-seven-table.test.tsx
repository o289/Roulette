// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, cleanup, screen, within } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { grandSevenEffectMs } from "../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenEvent } from "../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../shared/games/grand-seven/protocol.ts";
import {
  advance,
  amount,
  button,
  card,
  click,
  commands,
  FakeSocket,
  fields,
  join,
  labels,
  makeState,
  openGrandSeven,
  openMatch,
  player,
  pressable,
  receive,
  shows,
  text,
  useGrandSevenTest,
} from "./helpers/grand-seven.tsx";

vi.mock(
  "../../src/games/grand-seven/presentation/grand-seven-stage.tsx",
  () => import("./helpers/fake-grand-seven-stage.tsx"),
);

useGrandSevenTest();

const DRAW = /^DRAW/;
const CASH_OUT = /CASH OUT/;
const ADD_BET = /^追加BET/;
const FLIP_DRAW = "ドロー開始";
const times = (value: number) => new RegExp(`×\\s*${value}(?!\\d)|(?<!\\d)${value}\\s*倍`);
const hand = () => screen.getByLabelText("自分の手札");
const dealer = () => screen.getByLabelText("ディーラー");
const timer = () => screen.getByRole("timer").textContent!;
const chip = (value: string) => button(`${value}のコインを追加`);

const mine = (over: Partial<GrandSevenPublicState["mine"]> = {}) => ({
  pendingBet: 0,
  canBet: true,
  maxBet: 4_750,
  canDraw: true,
  canCashOut: true,
  ...over,
});

/** 追加BETのチップ選択が閉じていれば、開く。 */
async function openChips() {
  if (!screen.queryByRole("button", { name: "100のコインを追加" })) await click(button(ADD_BET));
}

test("現在と規定のラウンド、所持チップ、順位、残り時間を出す", async () => {
  const me = player("red", "AOI", { balance: 87_654, rank: 2 });
  const rival = player("blue", "MIDORI", { balance: 90_000, rank: 1 });
  await openMatch(makeState({ players: [me, rival] }));
  assert.match(text(), /ROUND\D*3\s*\/\s*7/);
  assert.match(text(), /87,654/);
  assert.match(button(/順位/).textContent!, /2/);
  assert.match(timer(), /30/);
  await advance(3_000);
  assert.match(timer(), /27/);

  await receive(makeState({ players: [{ ...me, balance: 12_345_678_901 }, rival] }));
  assert.match(text(), /123\.4億/);
});

test("自分の手札と、倍率と配当額を出す", async () => {
  const me = player("red", "AOI", {
    numbers: [card("n08"), card("n05")],
    bonuses: [card("plus04")],
    double: card("times2"),
    // 札や確定BETから計算しても出ない値にして、サーバーの値を出すことを確かめる。
    multiplier: 91,
    payout: 7_777,
  });
  await openMatch(makeState({ players: [me, player("blue", "MIDORI")] }));
  const shown = labels(hand());
  for (const name of ["8", "5", "+4", "×2"]) assert.ok(shown.includes(name), `${name}の札`);
  assert.ok(shows(hand(), times(91)), "×91");
  assert.match(text(), /7,777/);
});

test("ディーラーは、公開前は見えている合計と「?」を、公開後は合計だけを出す", async () => {
  const state = makeState();
  const open = card("n12");
  const bonus = card("plus06");
  // 合計は、札から計算しても出ない値にする。
  await openMatch(
    makeState({ dealer: { ...state.dealer, numbers: [open], bonuses: [bonus], total: 37 } }),
  );
  assert.match(dealer().textContent!, /37\s*\+?\s*[?？]/);
  for (const name of ["12", "+6"]) assert.ok(labels(dealer()).includes(name), `表の札 ${name}`);
  assert.ok(!labels(dealer()).includes("9"), "裏の札は出さない");

  await receive(
    makeState({
      phase: "dealer",
      dealer: {
        ...state.dealer,
        numbers: [open, card("n09")],
        bonuses: [bonus],
        hole: null,
        total: 58,
        status: "stood",
      },
    }),
  );
  assert.match(dealer().textContent!, /58/);
  assert.doesNotMatch(dealer().textContent!, /[?？]/);
  for (const name of ["12", "+6", "9"]) assert.ok(labels(dealer()).includes(name), `札 ${name}`);
});

test("ほかの席に、倍率と状態(BUST、確定、GRAND SEVEN、追加BET不可)を出す", async () => {
  await openMatch(
    makeState({
      players: [
        player("red", "AOI"),
        player("blue", "MIDORI", { status: "bust", multiplier: 11 }),
        player("green", "KAEDE", { status: "cashedOut", multiplier: 22 }),
        player("black", "SUMI", { status: "grandSeven", multiplier: 33 }),
        player("gold", "KOGANE", { frozen: true, multiplier: 44 }),
      ],
    }),
  );
  const states = [/BUST/, /確定/, /GRAND SEVEN/, /追加BET不可/];
  [
    ["MIDORI", 11],
    ["KAEDE", 22],
    ["SUMI", 33],
    ["KOGANE", 44],
  ].forEach(([name, multiplier], index) => {
    const tag = screen.getByLabelText(`${name}の席`);
    assert.ok(shows(tag, times(multiplier as number)), `${name}の倍率`);
    const seat = tag.textContent!;
    states.forEach((state, other) => {
      if (other === index) assert.match(seat, state, `${name}の状態`);
      else assert.doesNotMatch(seat, state, `${name}に別の状態`);
    });
  });
});

test("一覧で、全員の所持・BET・倍率・配当額・累計BET・NPCの性格と、山札の残り枚数を確認できる", async () => {
  await openMatch(
    makeState({
      players: [
        // 一覧では、1億以上も省略せずに正確な値を出す。
        player("red", "AOI", {
          balance: 12_345_678_901,
          bet: 234_567_891,
          multiplier: 91,
          payout: 345_678_912_345,
          totalBet: 456_789_123,
        }),
        player("blue", "NPC 01", {
          npc: { number: 1, personality: "gambler" },
          balance: 2_468,
          bet: 500,
          multiplier: 67,
          payout: 3_777,
          totalBet: 1_111,
        }),
      ],
    }),
  );
  await click(button(/順位/));
  const dialog = screen.getByRole("dialog");
  const row = (name: string) => {
    const rows = [
      ...within(dialog).queryAllByRole("row"),
      ...within(dialog).queryAllByRole("listitem"),
    ];
    return rows.find((element) => element.textContent!.includes(name))!;
  };
  for (const [name, values, multiplier] of [
    ["AOI", ["12,345,678,901", "234,567,891", "345,678,912,345", "456,789,123"], 91],
    ["NPC 01", ["2,468", "500", "3,777", "1,111"], 67],
  ] as const) {
    const cells = fields(row(name));
    for (const value of values)
      assert.ok(
        cells.some((cell) => amount(value).test(cell)),
        `${name}の${value}`,
      );
    assert.ok(
      cells.some((cell) => times(multiplier).test(cell)),
      `${name}の倍率`,
    );
  }
  assert.ok(row("NPC 01").textContent!.includes("ギャンブラー型"));
  assert.match(text(), /山札\D*61/);
});

test("サーバーが有効とした操作のボタンだけ押せる", async () => {
  await openMatch(makeState({ mine: mine({ canBet: false, canCashOut: false }) }));
  assert.equal(pressable(DRAW), true);
  assert.equal(pressable(CASH_OUT), false);
  assert.equal(pressable(ADD_BET), false);
  await receive(makeState({ decision: 8, mine: mine({ canDraw: false }) }));
  assert.equal(pressable(DRAW), false);
  assert.equal(pressable(CASH_OUT), true);
  assert.equal(pressable(ADD_BET), true);
  await receive(
    makeState({
      decision: 9,
      active: "blue",
      mine: mine({ canBet: false, canDraw: false, canCashOut: false }),
    }),
  );
  for (const name of [DRAW, CASH_OUT, ADD_BET]) assert.equal(pressable(name), false);
});

test("演出中はボタンが押せず、残り時間は減らない", async () => {
  // 端末の時計がサーバーより遅れていても、サーバーの時刻で数える。
  const serverTime = Date.now() + 60_000;
  await openMatch(
    makeState({
      serverTime,
      readyAt: serverTime + 2_000,
      deadline: serverTime + 32_000,
      mine: mine(),
    }),
  );
  for (const name of [DRAW, CASH_OUT, ADD_BET]) assert.equal(pressable(name), false);
  assert.match(timer(), /30/);
  await advance(1_500);
  for (const name of [DRAW, CASH_OUT, ADD_BET]) assert.equal(pressable(name), false);
  assert.match(timer(), /30/);
  await advance(1_000);
  for (const name of [DRAW, CASH_OUT, ADD_BET]) assert.equal(pressable(name), true);
  await advance(4_500);
  assert.match(timer(), /25/);
});

test("追加BETのチップは押すたびに送り、戻すと消すも送る。残りを超える額面は押せない", async () => {
  await openMatch(makeState({ mine: mine() }));
  await openChips();
  await click(chip("100"));
  await click(chip("100"));
  await receive(makeState({ mine: mine({ pendingBet: 200, maxBet: 150, canCashOut: false }) }));
  await openChips();
  assert.equal(chip("5").disabled, false);
  assert.equal(chip("10").disabled, false);
  assert.equal(chip("25").disabled, false);
  assert.equal(chip("100").disabled, false);
  assert.equal(chip("500").disabled, true);
  assert.equal(chip("1,000").disabled, true);
  assert.doesNotMatch(text(), /保有/);
  await click(button("1つ戻す"));
  await click(button("クリア"));
  assert.deepEqual(commands(), [
    { type: "betChip", value: 100 },
    { type: "betChip", value: 100 },
    { type: "undoBet" },
    { type: "clearBet" },
  ]);
});

test("未確定BETがある時はその額を出し、CASH OUTは押せない", async () => {
  await openMatch(makeState({ mine: mine({ pendingBet: 731, canCashOut: false }) }));
  assert.match(text(), /731/);
  assert.equal(pressable(CASH_OUT), false);
  assert.equal(pressable(DRAW), true);
});

test("DRAWとCASH OUTは押すとそのまま送り、対象を選ぶ画面は出ない", async () => {
  await openMatch(makeState({ mine: mine() }));
  await click(button(DRAW));
  assert.deepEqual(commands(), [{ type: "draw" }]);
  assert.equal(screen.queryByRole("dialog"), null);
  await receive(makeState({ decision: 8, mine: mine() }));
  await click(button(CASH_OUT));
  assert.deepEqual(commands(), [{ type: "draw" }, { type: "cashOut" }]);
  assert.equal(screen.queryByRole("dialog"), null);
});

test("FLIP THREE の受付では、追加BETと「ドロー開始」だけを出し、残り時間を出す", async () => {
  const now = Date.now();
  await openMatch(
    makeState({ phase: "flipThreeBet", deadline: now + 15_000, mine: mine({ canCashOut: false }) }),
  );
  assert.equal(pressable(ADD_BET), true);
  assert.equal(pressable(FLIP_DRAW), true);
  assert.equal(screen.queryByRole("button", { name: DRAW }), null);
  assert.equal(screen.queryByRole("button", { name: CASH_OUT }), null);
  assert.match(timer(), /15/);
  await click(button(FLIP_DRAW));
  assert.deepEqual(commands(), [{ type: "draw" }]);
});

test("試合中の画面に、退出・ロビーへ戻る・ゲーム選択へ戻るのボタンがない", async () => {
  const leaving = /退出|ロビーへ戻る|ゲーム選択へ戻る/;
  await openMatch(makeState({ mine: mine() }));
  assert.equal(pressable(DRAW), true);
  assert.equal(screen.queryByRole("button", { name: leaving }), null);
  await receive(makeState({ active: "blue", mine: mine({ canDraw: false, canCashOut: false }) }));
  assert.equal(screen.queryByRole("button", { name: leaving }), null);
});

test("切断中は再接続の案内を出し、戻ると最新の状態を出す", async () => {
  await openMatch(makeState({ mine: mine() }));
  assert.doesNotMatch(text(), /再接続/);
  await act(async () => FakeSocket.made[0]!.close());
  await advance(0);
  assert.match(text(), /再接続/);
  for (const name of [DRAW, CASH_OUT, ADD_BET]) assert.equal(pressable(name), false);
  await advance(1_000);
  assert.equal(FakeSocket.made.length, 2);
  await join();
  await receive(makeState({ round: 4, decision: 12, mine: mine() }));
  assert.doesNotMatch(text(), /再接続/);
  assert.match(text(), /ROUND\D*4\s*\/\s*7/);
  assert.equal(pressable(DRAW), true);
});

test("演出の間は手札・倍率・所持を前の表示のままにし、終わると新しい状態になる", async () => {
  const first = card("n08");
  const drawn = card("n05");
  const before = player("red", "AOI", {
    numbers: [first],
    multiplier: 81,
    payout: 2_111,
    balance: 6_100,
  });
  const rival = player("blue", "MIDORI");
  await openMatch(makeState({ players: [before, rival] }));
  const event: GrandSevenEvent = {
    type: "draw",
    to: "red",
    source: "turn",
    card: drawn,
    result: "kept",
    addBet: 1_000,
  };
  const duration = grandSevenEffectMs(event);
  const now = Date.now();
  await receive(
    makeState({
      decision: 8,
      readyAt: now + duration,
      deadline: now + duration + 30_000,
      step: { seq: 2, startedAt: now, event },
      players: [
        {
          ...before,
          numbers: [first, drawn],
          multiplier: 93,
          payout: 16_999,
          balance: 5_100,
          bet: 1_250,
        },
        rival,
      ],
    }),
  );
  const old = () => {
    assert.ok(!labels(hand()).includes("5"), "引いた札はまだ出さない");
    assert.ok(shows(hand(), times(81)), "×81");
    assert.match(text(), /6,100/);
    assert.doesNotMatch(text(), /5,100|16,999/);
  };
  old();
  await advance(duration - 300);
  old();
  await advance(600);
  assert.ok(labels(hand()).includes("5"));
  assert.ok(shows(hand(), times(93)), "×93");
  assert.match(text(), /5,100/);
});

test("入り直して演出の途中の状態が最初に届いたら、すぐ新しい手札を出す", async () => {
  const first = card("n08");
  const second = card("n05");
  const third = card("n03");
  /** 最後の札を引いた演出が、始まったばかりの状態。 */
  const drawing = (seq: number, numbers: (typeof first)[], multiplier: number) => {
    const now = Date.now();
    const event: GrandSevenEvent = {
      type: "draw",
      to: "red",
      source: "turn",
      card: numbers.at(-1)!,
      result: "kept",
    };
    const duration = grandSevenEffectMs(event);
    return makeState({
      decision: seq,
      readyAt: now + duration,
      deadline: now + duration + 30_000,
      step: { seq, startedAt: now, event },
      players: [player("red", "AOI", { numbers, multiplier }), player("blue", "MIDORI")],
    });
  };
  await openMatch(drawing(2, [first, second], 93));
  assert.ok(labels(hand()).includes("5"));
  assert.ok(shows(hand(), times(93)), "×93");

  // 切れてつなぎ直した時も、前の表示に戻さない。
  await act(async () => FakeSocket.made[0]!.close());
  await advance(1_000);
  await join();
  await receive(drawing(3, [first, second, third], 67));
  assert.ok(labels(hand()).includes("3"));
  assert.ok(shows(hand(), times(67)), "×67");
});

test("部屋がないと返された時は、案内を出し、つなぎ直さず操作もできない", async () => {
  await openMatch(makeState({ mine: mine() }));
  assert.equal(screen.queryByRole("alert"), null);
  const socket = FakeSocket.made[0]!;
  await act(async () => {
    socket.receive({ type: "error", code: "not_found" });
    // サーバーは、知らせを送った後に接続を閉じる。
    socket.close();
  });
  await advance(10_000);
  assert.equal(FakeSocket.made.length, 1);
  assert.notEqual(screen.getByRole("alert").textContent!.trim(), "");
  assert.doesNotMatch(text(), /再接続しています|再接続中/);
  for (const name of [DRAW, CASH_OUT, ADD_BET]) assert.equal(pressable(name), false);
});

test("SECOND CHANCE を持つ時は、手札とディーラーの欄に札を出し、順位の一覧で保有が分かる", async () => {
  const state = makeState();
  await openMatch(
    makeState({
      players: [player("red", "AOI", { secondChance: card("second") }), player("blue", "MIDORI")],
      dealer: { ...state.dealer, secondChance: card("second") },
    }),
  );
  assert.ok(labels(hand()).includes("SECOND CHANCE"), "手札");
  assert.ok(labels(dealer()).includes("SECOND CHANCE"), "ディーラー");
  await click(button(/順位/));
  const row = (name: string) =>
    within(screen.getByRole("dialog"))
      .getAllByRole("row")
      .find((element) => element.textContent!.includes(name))!;
  assert.ok(fields(row("AOI")).includes("保有"));
  assert.ok(!fields(row("MIDORI")).includes("保有"));
});

test("番の人の席の札に印を付け、番が移ると印も移る", async () => {
  await openMatch(makeState({ active: "blue" }));
  const current = (name: string) =>
    screen.getByLabelText(`${name}の席`).getAttribute("aria-current");
  assert.equal(current("MIDORI"), "true");
  assert.equal(current("AOI"), null);
  await receive(makeState({ active: "red" }));
  assert.equal(current("AOI"), "true");
  assert.equal(current("MIDORI"), null);
});

test("最初の状態の前に部屋がないと返されたら、ホストはゲーム選択へ戻れる", async () => {
  const host = await openGrandSeven({ started: true });
  await join();
  assert.equal(screen.queryByRole("button", { name: "ゲーム選択へ戻る" }), null);
  await act(async () => FakeSocket.made[0]!.receive({ type: "error", code: "not_found" }));
  await click(button("ゲーム選択へ戻る"));
  assert.deepEqual(
    host.send.mock.calls.map(([command]) => command),
    [{ type: "returnToFloor", transitionId: 1 }],
  );
  cleanup();

  FakeSocket.made = [];
  await openGrandSeven({ started: true, host: false });
  await join();
  await act(async () => FakeSocket.made[0]!.receive({ type: "error", code: "not_found" }));
  assert.ok(screen.getByRole("alert"));
  assert.equal(screen.queryByRole("button", { name: "ゲーム選択へ戻る" }), null);
});
