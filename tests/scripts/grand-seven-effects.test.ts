import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { grandSevenEffectMs } from "../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenPublicState } from "../../shared/games/grand-seven/protocol.ts";
import { card, dealer, player, publicState, step } from "../helpers/grand-seven-state.ts";

const effectPlan = () => import("../../src/games/grand-seven/presentation/effect-plan.ts");

type Place = { at: string; seat?: string; seatIndex?: number; zone?: string; index?: number };
type Move = {
  kind: "card" | "chip";
  id?: string;
  from: Place;
  to: Place;
  startMs: number;
  endMs: number;
  faceUp?: boolean; // 動き終わりの向き
  scale?: number; // 動き終わりの大きさ(置いた札は1)
  amount?: number; // チップの動きの額
};
type Final = {
  cards: {
    id: string;
    seat: string;
    zone: string;
    index: number;
    face: string | null;
    gray: boolean;
    seatIndex?: number;
  }[];
  chips: { seat: string; seatIndex?: number; kind: "bet" | "add"; amount: number }[];
};

/** サーバーの状態から決まる、札の置き場。 */
function placed(state: GrandSevenPublicState) {
  const hands = [
    ...state.players.map((p) => ({ seat: p.id as string, hand: p, actions: p.actions })),
    { seat: "dealer", hand: state.dealer, actions: [] },
  ];
  return hands.flatMap(({ seat, hand, actions }) => {
    const zones = {
      number: [
        ...hand.numbers,
        ...(hand.bustCard ? [hand.bustCard] : []),
        ...(seat === "dealer" && state.dealer.hole ? [state.dealer.hole] : []),
      ],
      bonus: [...hand.bonuses, ...(hand.double ? [hand.double] : [])],
      second: hand.secondChance ? [hand.secondChance] : [],
      action: actions,
    };
    return Object.entries(zones).flatMap(([zone, cards]) =>
      cards.map(({ id, face }, index) => ({ id, seat, zone, index, face })),
    );
  });
}

const sorted = <T>(items: readonly T[]) =>
  [...items].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const layoutOf = (final: Final) =>
  sorted(final.cards.map(({ id, seat, zone, index, face }) => ({ id, seat, zone, index, face })));

test("引いた札は、山札から裏向きで中央へ出て、表で大きく見せ、置き場へ移る", async () => {
  const { planCue } = await effectPlan();
  const cases = [
    { to: "red", source: "turn", deck: "playerDeck" },
    { to: "dealer", source: "dealer", deck: "dealerDeck" },
  ] as const;
  for (const { to, source, deck } of cases) {
    const drawn = card("c2", "n05");
    const numbers = [card("c1", "n03"), drawn];
    const state = publicState({
      players: [player("red", to === "red" ? { numbers } : {}), player("blue")],
      dealer: dealer(to === "dealer" ? { numbers } : {}),
    });
    const current = step(1, { type: "draw", to, source, card: drawn, result: "kept" });
    const moves: Move[] = planCue(state, current)
      .moves.filter((move: Move) => move.kind === "card" && move.id === "c2")
      .sort((a: Move, b: Move) => a.startMs - b.startMs);
    const first = moves[0]!;
    assert.deepEqual([first.from.at, first.to.at, first.faceUp], [deck, "center", false]);
    assert.ok(
      moves.some((m) => m.to.at === "center" && m.faceUp === true && m.scale! > 1),
      "中央で表にして大きく見せる",
    );
    const last = moves.at(-1)!;
    assert.deepEqual(
      [last.to.at, last.to.seat, last.to.zone, last.to.index],
      ["seat", to, "number", 1],
    );
    assert.deepEqual([last.faceUp, last.scale], [true, 1]);
    moves.forEach((move, i) => {
      assert.ok(move.endMs > move.startMs);
      if (i > 0) assert.ok(move.startMs >= moves[i - 1]!.endMs, "動きは順に行う");
    });
    assert.ok(last.endMs <= grandSevenEffectMs(current.event));
  }
});

test("加算・×2・FREEZE・FLIP THREE・SECOND CHANCE の演出は、対象の席で起きる", async () => {
  const { planCue } = await effectPlan();
  // 状態は出来事を適用した後の形なので、置き場に残る札はケースごとに入れる。
  const seatsOf = (
    event: Parameters<typeof step>[1],
    name: string,
    blue: Parameters<typeof player>[1] = {},
    state = publicState({ players: [player("red"), player("blue", blue), player("green")] }),
  ) =>
    (planCue(state, step(1, event)).effects as { name: string; seat: string }[])
      .filter((effect) => effect.name === name)
      .map((effect) => effect.seat)
      .sort();
  const draw = (face: "plus04" | "times2" | "freeze") =>
    ({ type: "draw", to: "blue", source: "turn", card: card("c1", face), result: "kept" }) as const;

  assert.deepEqual(seatsOf(draw("plus04"), "bonus", { bonuses: [card("c1", "plus04")] }), ["blue"]);
  assert.deepEqual(seatsOf(draw("times2"), "double", { double: card("c1", "times2") }), ["blue"]);
  assert.deepEqual(
    seatsOf(draw("freeze"), "freeze", { actions: [card("c1", "freeze")], frozen: true }),
    ["blue"],
  );
  assert.deepEqual(
    seatsOf({ type: "flipThreeStart", to: "blue" }, "flipThree", {
      actions: [card("c0", "three")],
      pendingFlipThree: 1,
    }),
    ["blue"],
  );
  // 重なった札と使った SECOND CHANCE は捨て札になり、元の札だけが残る。
  assert.deepEqual(
    seatsOf(
      {
        type: "draw",
        to: "blue",
        source: "turn",
        card: card("c2", "n07"),
        result: "secondChance",
        used: card("c3", "second"),
      },
      "secondChance",
      { numbers: [card("c1", "n07")] },
    ),
    ["blue"],
  );
  // ディーラーが配布で引いた FREEZE は、全員が対象。
  assert.deepEqual(
    seatsOf(
      {
        type: "draw",
        to: "dealer",
        source: "deal",
        card: card("c4", "freeze"),
        result: "discarded",
      },
      "freeze",
      {},
      publicState({
        players: (["red", "blue", "green"] as const).map((id) => player(id, { frozen: true })),
      }),
    ),
    ["blue", "green", "red"],
  );
  // ディーラーが自分の番で引いた FREEZE は、どの席にも効かない。
  assert.deepEqual(
    seatsOf(
      {
        type: "draw",
        to: "dealer",
        source: "dealer",
        card: card("c5", "freeze"),
        result: "discarded",
      },
      "freeze",
    ),
    [],
  );
});

test("BUST した席の札だけが灰色になり、ほかの席の同じ数字は変わらない", async () => {
  const { planCue } = await effectPlan();
  const state = publicState({
    players: [
      player("red", { numbers: [card("c1", "n07")] }),
      player("blue", {
        status: "bust",
        numbers: [card("c2", "n07"), card("c3", "n03")],
        bonuses: [card("c4", "plus04")],
        actions: [card("c5", "freeze")],
        bustCard: card("c6", "n07"),
      }),
    ],
    dealer: dealer({ numbers: [card("c7", "n07")] }),
  });
  const current = step(1, {
    type: "draw",
    to: "blue",
    source: "turn",
    card: card("c6", "n07"),
    result: "bust",
  });
  const final: Final = planCue(state, current).final;
  assert.deepEqual(
    final.cards
      .filter((c) => c.gray)
      .map((c) => c.id)
      .sort(),
    ["c2", "c3", "c4", "c5", "c6"],
  );
  assert.equal(final.cards.length, 7);
});

/** 公開の後の卓。red は確定、blue は BUST、green は追加BETをして確定。 */
const table = () =>
  publicState({
    phase: "dealer",
    players: [
      player("red", {
        status: "cashedOut",
        numbers: [card("c1", "n07"), card("c2", "n03")],
        bonuses: [card("c3", "plus04")],
        double: card("c4", "times2"),
        secondChance: card("c5", "second"),
        actions: [card("c6", "freeze")],
      }),
      player("blue", {
        status: "bust",
        numbers: [card("c7", "n02")],
        bustCard: card("c8", "n02"),
      }),
      player("green", { status: "cashedOut", numbers: [card("c9", "n11")], bet: 800 }),
    ],
    dealer: dealer({ numbers: [card("c10", "n10"), card("c11", "n05")], total: 15 }),
  });

test("ディーラーの公開・清算・回収の後の配置は、サーバーの状態と一致する", async () => {
  const { planCue } = await effectPlan();
  const state = table();
  const reveal = planCue(
    state,
    step(1, { type: "dealerReveal", card: card("c11", "n05"), result: "kept" }),
  ).final as Final;
  assert.deepEqual(layoutOf(reveal), sorted(placed(state)));
  const grayIds = (final: Final) =>
    final.cards
      .filter((c) => c.gray)
      .map((c) => c.id)
      .sort();
  assert.deepEqual(grayIds(reveal), ["c7", "c8"], "BUST した手札は灰色のまま");
  assert.deepEqual(
    sorted(reveal.chips.map(({ seat, kind, amount }) => ({ seat, kind, amount }))),
    sorted([
      { seat: "red", kind: "bet", amount: 500 },
      { seat: "green", kind: "bet", amount: 500 },
      { seat: "green", kind: "add", amount: 300 },
    ]),
  );
  const settled = planCue(
    state,
    step(2, {
      type: "settlement",
      results: [
        { owner: "red", result: "win", received: 1_000 },
        { owner: "blue", result: "lose", received: 0 },
        { owner: "green", result: "push", received: 800 },
      ],
    }),
  ).final as Final;
  // 札の片付けは次のラウンドのリセット(#190 の要件51)なので、清算の後も状態のとおりに残る。
  assert.deepEqual(layoutOf(settled), sorted(placed(state)));
  assert.deepEqual(grayIds(settled), ["c7", "c8"], "清算の後も灰色のまま");
  assert.deepEqual(settled.chips, [], "清算の後、BETの置き場にチップは残らない");

  // 公開の前の裏の札は、裏のまま置く。
  const hidden = publicState({
    dealer: dealer({ numbers: [card("c1", "n10")], hole: { id: "c2", face: null }, total: 10 }),
  });
  const dealt = planCue(
    hidden,
    step(3, {
      type: "draw",
      to: "dealer",
      source: "deal",
      card: { id: "c2", face: null },
      result: "kept",
    }),
  ).final as Final;
  assert.deepEqual(layoutOf(dealt), sorted(placed(hidden)));
});

test("回収したチップはトレーへ、支払いのチップはトレーから移る", async () => {
  const { planCue } = await effectPlan();
  const chipMoves = (event: Parameters<typeof step>[1]) =>
    (planCue(table(), step(1, event)).moves as Move[])
      .filter((move) => move.kind === "chip")
      .map(({ from, to, amount }) => ({
        from: from.seat ?? from.at,
        to: to.seat ?? to.at,
        amount,
      }));
  // green は確定して負けた席。blue のチップは BUST の時に回収済み。
  const moves = chipMoves({
    type: "settlement",
    results: [
      { owner: "red", result: "win", received: 1_000 },
      { owner: "blue", result: "lose", received: 0 },
      { owner: "green", result: "lose", received: 0 },
    ],
  });
  assert.ok(
    moves.some((m) => m.from === "tray" && m.to === "red"),
    "支払いはトレーから",
  );
  assert.deepEqual(
    moves
      .filter((m) => m.from === "green" && m.to === "tray")
      .map((m) => m.amount)
      .sort(),
    [300, 500],
    "BETと追加BETをトレーへ回収する",
  );
  assert.ok(!moves.some((m) => m.to === "green"), "負けた席にはチップを移さない");
  assert.ok(!moves.some((m) => m.from === "blue" || m.to === "blue"), "回収済みの席は動かない");

  const bust = chipMoves({
    type: "draw",
    to: "blue",
    source: "turn",
    card: card("c8", "n02"),
    result: "bust",
  });
  assert.ok(bust.length > 0);
  assert.ok(bust.every((m) => m.from === "blue" && m.to === "tray"));
});

const drawCase = () => {
  const drawn = card("c1", "plus04");
  return {
    state: publicState({ players: [player("red", { bonuses: [drawn] }), player("blue")] }),
    current: step(1, { type: "draw", to: "red", source: "turn", card: drawn, result: "kept" }),
  };
};

test("長さを過ぎた出来事は、再生せず最後の形を出す", async () => {
  const { planCue } = await effectPlan();
  const { state, current } = drawCase();
  const end = current.startedAt + grandSevenEffectMs(current.event);
  const playing = planCue(state, current, { now: end - 1, reducedMotion: false });
  assert.ok(playing.moves.length > 0);
  const done = planCue(state, current, { now: end, reducedMotion: false });
  assert.deepEqual(done.moves, []);
  assert.deepEqual(done.effects, []);
  assert.deepEqual(layoutOf(done.final), sorted(placed(state)));
});

test("動きを減らす設定では、最後の形を出す", async () => {
  const { planCue } = await effectPlan();
  const { state, current } = drawCase();
  const reduced = planCue(state, current, { now: current.startedAt, reducedMotion: true });
  assert.deepEqual(reduced.moves, []);
  assert.deepEqual(layoutOf(reduced.final), sorted(placed(state)));
});

test("ラウンドの開始で自動BETのチップが各席のBETの置き場へ移り、試合の終了の後はチップが残らない", async () => {
  const { planCue } = await effectPlan();
  const state = publicState({
    players: [player("red"), player("blue", { bet: 700, autoBet: 700 })],
  });
  const start = planCue(
    state,
    step(1, {
      type: "roundStart",
      round: 1,
      bets: [
        { owner: "red", amount: 500 },
        { owner: "blue", amount: 700 },
      ],
    }),
  );
  assert.deepEqual(
    sorted(
      (start.moves as Move[])
        .filter((move) => move.kind === "chip")
        .map((move) => [move.to.at, move.to.seat, move.amount]),
    ),
    sorted([
      ["bet", "red", 500],
      ["bet", "blue", 700],
    ]),
  );
  // 状態には BET の額が残っていても、終了の後の卓にチップは置かない。
  const done = planCue(state, step(2, { type: "finished", winners: ["red"] })).final as Final;
  assert.deepEqual(done.chips, []);
});

test("席の番号は、状態の並びではなく持ち主の番号から決まる", async () => {
  const { planCue } = await effectPlan();
  const state = publicState({
    order: ["purple", "red"],
    players: [
      player("purple", { numbers: [card("c1", "n07")] }),
      player("red", { numbers: [card("c2", "n03")] }),
    ],
  });
  const plan = planCue(
    state,
    step(1, {
      type: "draw",
      to: "purple",
      source: "turn",
      card: card("c1", "n07"),
      result: "kept",
    }),
  );
  const final = plan.final as Final;
  const expected = { purple: 5, red: 0 };
  for (const [seat, seatIndex] of Object.entries(expected)) {
    const placedAt = [...final.cards, ...final.chips].filter((item) => item.seat === seat);
    assert.equal(placedAt.length, 2, `${seat} の札とBET`);
    assert.ok(
      placedAt.every((item) => item.seatIndex === seatIndex),
      `${seat} の席の番号`,
    );
  }
  const last = (plan.moves as Move[])
    .filter((move) => move.id === "c1")
    .sort((a, b) => a.startMs - b.startMs)
    .at(-1)!;
  assert.deepEqual([last.to.seat, last.to.seatIndex], ["purple", 5]);
});

test("ディーラーの裏の札は、伏せてあった数字の枠でめくってから、BONUS か捨て札へ移る", async () => {
  const { planCue } = await effectPlan();
  const numbers = [card("c1", "n10")];
  const cases = [
    { face: "plus04" as const, dealt: { bonuses: [card("c2", "plus04")] }, to: "bonus" },
    { face: "times2" as const, dealt: { double: card("c2", "times2") }, to: "bonus" },
    // 重なった数字と使った SECOND CHANCE は、捨て札になる。
    { face: "n10" as const, dealt: {}, to: "discard", used: card("c3", "second") },
  ];
  for (const { face, dealt, to, ...rest } of cases) {
    const state = publicState({ phase: "dealer", dealer: dealer({ numbers, ...dealt }) });
    const moves = (
      planCue(
        state,
        step(1, {
          type: "dealerReveal",
          card: card("c2", face),
          result: to === "discard" ? "secondChance" : "kept",
          ...rest,
        }),
      ).moves as Move[]
    )
      .filter((move) => move.id === "c2")
      .sort((a, b) => a.startMs - b.startMs);
    const spot = (place: Place) => [place.at, place.zone, place.index];
    // 公開の前は、数字の列の2枚目に伏せてある。
    assert.deepEqual(spot(moves[0]!.from), ["seat", "number", 1], `${face} の始まり`);
    assert.deepEqual(spot(moves[0]!.to), ["seat", "number", 1], `${face} はその場でめくる`);
    assert.equal(moves[0]!.faceUp, true);
    assert.equal(moves.length, 2, `${face} はめくった後に移る`);
    assert.deepEqual(spot(moves[1]!.from), ["seat", "number", 1]);
    assert.ok(moves[1]!.startMs >= moves[0]!.endMs);
    assert.equal(moves[1]!.to.zone ?? moves[1]!.to.at, to, `${face} の行き先`);
  }
});
