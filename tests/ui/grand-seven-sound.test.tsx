// @vitest-environment jsdom
// 3D画面だけを代わりにして、部屋の画面から通して音を確かめる。
import assert from "node:assert/strict";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { grandSevenEffectMs } from "../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenEvent } from "../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../shared/games/grand-seven/protocol.ts";
import { playMatchOutcome } from "../../src/games/common/presentation/match-outcome-audio.ts";
import { planCue, type EffectName } from "../../src/games/grand-seven/presentation/effect-plan.ts";
import {
  FakeAudioContext,
  heard,
  resetSounds,
  sounding,
  SuspendedAudioContext,
  uncut,
} from "./helpers/fake-sound.ts";
import { expected } from "./helpers/sound-table.ts";
import {
  advance,
  card,
  join,
  makeState,
  openGrandSeven,
  player,
  receive,
  text,
  useGrandSevenTest,
} from "./helpers/grand-seven.tsx";

vi.mock("../../src/games/grand-seven/scene/table-scene.ts", () => ({
  GrandSevenTableScene: class {
    readonly ready = Promise.resolve();
    setView() {}
    play() {}
    stats() {
      return null;
    }
    dispose() {}
  },
}));

useGrandSevenTest();
beforeEach(() => {
  resetSounds();
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

type Draw = Extract<GrandSevenEvent, { type: "draw" }>;
const draw = (face: Parameters<typeof card>[0], over: Partial<Draw> = {}): Draw => ({
  type: "draw",
  to: "red",
  source: "turn",
  card: card(face),
  result: "kept",
  ...over,
});
const reveal = (
  face: Parameters<typeof card>[0],
  result: "kept" | "bust" | "secondChance" = "kept",
): GrandSevenEvent => ({
  type: "dealerReveal",
  card: card(face),
  result,
  ...(result === "secondChance" ? { used: card("second") } : {}),
});

/** 試合の画面を開き、画面を1回押す(ブラウザは、押すまで音を許さない)。 */
async function openScreen() {
  await openGrandSeven({ started: true });
  await join();
  await press();
}
async function press() {
  const screen = document.querySelector(".gs-screen")!;
  await act(async () => {
    fireEvent.pointerDown(screen);
    fireEvent.pointerUp(screen);
    fireEvent.click(screen);
  });
}

let seq = 0;
/** 出来事を適用した後の状態。`ago` は、出来事が始まってからの経過(ミリ秒)。 */
function stateOf(
  event: GrandSevenEvent,
  over: Partial<GrandSevenPublicState> = {},
  ago = 0,
): GrandSevenPublicState {
  return makeState({ step: { seq: ++seq, startedAt: Date.now() - ago, event }, ...over });
}

/** 効果音が鳴り終わるまで待てる長さ。 */
const TAIL_MS = 1_000;

/** 出来事を届け、終わりまで進めて、その間に鳴った音を返す(時刻は出来事の始めから)。 */
async function play(event: GrandSevenEvent, over: Partial<GrandSevenPublicState> = {}) {
  resetSounds();
  const state = stateOf(event, over);
  await receive(state);
  await advance(grandSevenEffectMs(event) + TAIL_MS);
  return heard(state.step!.startedAt);
}

/** 画面の演出の計画で、その効果が始まる時刻。 */
function effectAt(event: GrandSevenEvent, name: EffectName) {
  const found = planCue(makeState(), { seq: 0, startedAt: 0, event }).effects.find(
    (effect) => effect.name === name,
  );
  assert.ok(found, name);
  return found.startMs;
}

test("札を引く出来事と、ディーラーの公開では、出来事の始めにカードの音が1回鳴る", async () => {
  await openScreen();
  const events: [string, GrandSevenEvent][] = [
    ["配布の数字", draw("n03", { source: "deal" })],
    [
      "ディーラーの裏のカード",
      {
        type: "draw",
        to: "dealer",
        source: "deal",
        card: { id: "back", face: null },
        result: "kept",
      },
    ],
    ["自分が数字を引く", draw("n04")],
    ["ほかの席が追加BETをして数字を引く", draw("n05", { to: "blue", addBet: 250 })],
    ["FLIP THREE の中の数字", draw("n06", { source: "flipThree" })],
    ["ディーラーが数字を引く", draw("n07", { to: "dealer", source: "dealer" })],
    ["配布の SECOND CHANCE", draw("second", { source: "deal" })],
    ["配布の FLIP THREE", draw("three", { source: "deal" })],
    ["自分の番で SECOND CHANCE を引く", draw("second")],
    ["自分の番で FLIP THREE を引く", draw("three")],
    ["SECOND CHANCE をもう1枚引いて捨てる", draw("second", { result: "discarded" })],
    ["BUST", draw("n08", { result: "bust" })],
    ["ディーラーの公開", reveal("n09")],
    ["ディーラーの公開で BUST", reveal("n09", "bust")],
    ["ディーラーの公開で加算がめくれる", reveal("plus04")],
    ["ディーラーの公開で×2がめくれる", reveal("times2")],
  ];
  for (const [name, event] of events)
    assert.deepEqual(await play(event), expected(["card", 0]), name);
});

test("加算・×2・FREEZE・SECOND CHANCE の発動・GRAND SEVEN では、演出が始まる時刻に、それぞれの音が鳴る", async () => {
  await openScreen();

  // 画面の演出が始まる時刻は、Issue の表のとおり(表は秒を小数2桁で書く)。
  assert.deepEqual(
    [
      effectAt(draw("plus04"), "bonus"),
      effectAt(draw("times2"), "double"),
      effectAt(draw("freeze"), "freeze"),
      effectAt(draw("n05", { result: "secondChance", used: card("second") }), "secondChance"),
      effectAt(reveal("n12", "secondChance"), "secondChance"),
      effectAt(draw("n07", { result: "grandSeven" }), "grandSeven"),
    ],
    [972, 1_152, 756, 576, 720, 1_350],
  );

  const plus = draw("plus04");
  assert.deepEqual(
    await play(plus),
    expected(["card", 0], ["bonus", effectAt(plus, "bonus")]),
    "加算",
  );
  const times = draw("times2");
  assert.deepEqual(
    await play(times),
    expected(["card", 0], ["double", effectAt(times, "double")]),
    "×2",
  );
  const freeze = draw("freeze");
  assert.deepEqual(
    await play(freeze),
    expected(["card", 0], ["freeze", effectAt(freeze, "freeze")]),
    "FREEZE",
  );
  const saved = draw("n05", { result: "secondChance", used: card("second") });
  assert.deepEqual(
    await play(saved),
    expected(["card", 0], ["secondChance", effectAt(saved, "secondChance")]),
    "SECOND CHANCE の発動",
  );
  const revealed = reveal("n12", "secondChance");
  assert.deepEqual(
    await play(revealed),
    expected(["card", 0], ["secondChance", effectAt(revealed, "secondChance")]),
    "ディーラーの公開で SECOND CHANCE の発動",
  );
  const seven = draw("n07", { result: "grandSeven" });
  assert.deepEqual(
    await play(seven),
    expected(["card", 0], ["grandSeven", effectAt(seven, "grandSeven")]),
    "GRAND SEVEN",
  );

  // ほかの席とディーラーが引いた時も、同じ音が鳴る(ディーラーの番の FREEZE は、別のテスト)。
  const others = [
    { to: "blue", source: "turn" },
    { to: "dealer", source: "dealer" },
  ] as const;
  for (const who of others) {
    const cases = [
      ["bonus", draw("plus04", who)],
      ["double", draw("times2", who)],
      ["secondChance", draw("n05", { ...who, result: "secondChance", used: card("second") })],
      ["grandSeven", draw("n07", { ...who, result: "grandSeven" })],
      ...(who.to === "blue" ? ([["freeze", draw("freeze", who)]] as const) : []),
    ] as const;
    for (const [name, event] of cases)
      assert.deepEqual(
        await play(event),
        expected(["card", 0], [name, effectAt(event, name)]),
        `${who.to} の ${name}`,
      );
  }
});

test("FLIP THREE の開始では、始めに FLIP THREE の音が鳴る", async () => {
  await openScreen();
  assert.deepEqual(
    await play({ type: "flipThreeStart", to: "red" }),
    expected(["flipThree", 0]),
    "1つ目の席",
  );
  assert.deepEqual(
    await play({ type: "flipThreeStart", to: "blue" }),
    expected(["flipThree", 0]),
    "次の席",
  );
});

test("配布でディーラーが FREEZE を引いて何人も凍っても、FREEZE の音は1回だけ鳴る", async () => {
  await openScreen();
  const event = draw("freeze", { to: "dealer", source: "deal" });
  const players = [
    player("red", "AOI", { frozen: true }),
    player("blue", "MIDORI", { frozen: true }),
    player("green", "KOH", { frozen: true }),
  ];
  const plan = planCue(makeState({ players }), { seq: 0, startedAt: 0, event });
  assert.equal(plan.effects.length, 3, "画面の演出は、凍った席の数だけある");
  assert.deepEqual(
    await play(event, { players }),
    expected(["card", 0], ["freeze", plan.effects[0]!.startMs]),
  );
});

test("ディーラーの番に引いた FREEZE では、カードの音だけが鳴る", async () => {
  await openScreen();
  assert.deepEqual(
    await play(draw("freeze", { to: "dealer", source: "dealer" }), {
      players: [player("red", "AOI", { frozen: true }), player("blue", "MIDORI")],
    }),
    expected(["card", 0]),
  );
});

test("ラウンドの開始・FLIP THREE の終わり・CASH OUT・清算では、音が鳴らない", async () => {
  await openScreen();
  const events: GrandSevenEvent[] = [
    { type: "roundStart", round: 4, bets: [{ owner: "red", amount: 250 }] },
    { type: "flipThreeEnd", to: "red", aborted: false },
    { type: "cashOut", owner: "red", multiplier: 2, payout: 500 },
    { type: "settlement", results: [{ owner: "red", result: "win", received: 500 }] },
  ];
  for (const event of events) assert.deepEqual(await play(event), [], event.type);
  // 同じ画面で、札を引けば鳴る(音が全部止まっているのではない)。
  assert.deepEqual(await play(draw("n02")), expected(["card", 0]));
});

test("動きを減らす設定では、効果音も出来事の始めに鳴る", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    addEventListener() {},
    removeEventListener() {},
  }));
  await openScreen();
  assert.deepEqual(await play(draw("plus04")), expected(["card", 0], ["bonus", 0]), "加算");
  assert.deepEqual(
    await play(draw("n07", { result: "grandSeven" })),
    expected(["card", 0], ["grandSeven", 0]),
    "GRAND SEVEN",
  );
});

test("同じ出来事の状態が届き直しても、音は重ねて鳴らない", async () => {
  await openScreen();
  const event = draw("plus04");
  const state = stateOf(event);
  await receive(state);
  await advance(500);
  await receive(structuredClone(state));
  await advance(1_000);
  await receive(structuredClone(state));
  await advance(grandSevenEffectMs(event));
  await receive(structuredClone(state));
  await advance(TAIL_MS);
  assert.deepEqual(
    heard(state.step!.startedAt),
    expected(["card", 0], ["bonus", effectAt(event, "bonus")]),
  );
});

test("途中から開いた時は、予定の時刻を過ぎた音を鳴らさない", async () => {
  await openScreen();
  /** 始まってから `ago` 経った加算の出来事を届けて、鳴った音を返す。 */
  const openedAt = async (ago: number) => {
    cleanup();
    resetSounds();
    await openScreen();
    const event = draw("plus04");
    const state = stateOf(event, {}, ago);
    await receive(state);
    await advance(grandSevenEffectMs(event));
    const origin = state.step!.startedAt;
    return { event, parts: heard(origin) };
  };
  /** 遅れて鳴らした音は、予定ではなく届いた時に鳴る。 */
  const from = (parts: ReturnType<typeof expected>, ago: number) =>
    parts.map((part) => ({ ...part, at: Math.max(part.at, ago) }));

  // カードの音は0.7秒過ぎたので鳴らさず、加算の音は予定の時刻に鳴る。
  const early = await openedAt(700);
  assert.deepEqual(early.parts, expected(["bonus", effectAt(early.event, "bonus")]), "0.7秒後");
  // 0.5秒までの遅れは鳴らす。
  const slight = await openedAt(300);
  const all = expected(["card", 0], ["bonus", effectAt(slight.event, "bonus")]);
  assert.deepEqual(
    slight.parts.map(({ sound }) => sound).sort(),
    all.map(({ sound }) => sound).sort(),
    "0.3秒後",
  );
  assert.deepEqual(
    slight.parts.filter(({ at }) => at > 500),
    from(all, 300).filter(({ at }) => at > 500),
    "0.3秒後の加算の音の時刻",
  );
  // どちらの予定も0.5秒より過ぎた。
  assert.deepEqual((await openedAt(2_000)).parts, [], "2秒後");
});

test("画面が隠れている時と、音が使えない時は音を鳴らさず、演出は表示される", async () => {
  const freeze = () => draw("freeze");
  /** FREEZE を届けて、演出の文字が出る時刻まで進める。 */
  const showFreeze = async () => {
    const event = freeze();
    const state = stateOf(event);
    await receive(state);
    await advance(grandSevenEffectMs(event) * 0.75);
    assert.match(text(), /追加BET不可/);
    await advance(grandSevenEffectMs(event));
    return heard(state.step!.startedAt);
  };

  await openScreen();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  assert.deepEqual(await showFreeze(), [], "画面が隠れている");
  hidden.mockReturnValue(false);
  // 見えるようになれば鳴る(隠れていることが、鳴らない理由)。
  assert.deepEqual(await play(draw("n02")), expected(["card", 0]), "画面が見えるようになった");

  for (const [name, context] of [
    ["ブラウザが音を許さない", SuspendedAudioContext],
    [
      "音の機能がない",
      class {
        constructor() {
          throw new Error("音を使えない");
        }
      },
    ],
  ] as const) {
    cleanup();
    resetSounds();
    vi.stubGlobal("AudioContext", context);
    await openScreen();
    assert.deepEqual(await showFreeze(), [], name);
  }
});

test("画面を閉じると、鳴っている音と、これから鳴る音が止まる", async () => {
  // 0.5秒は GRAND SEVEN の音の前、1.5秒は鳴っている途中。
  for (const ms of [1_500, 500]) {
    cleanup();
    resetSounds();
    await openScreen();
    const state = stateOf(draw("n07", { result: "grandSeven" }));
    await receive(state);
    await advance(ms);
    if (ms === 1_500) assert.ok(sounding() > 0, "閉じる前は鳴っている");
    cleanup();
    assert.equal(sounding(), 0, `${ms}ミリ秒で閉じた直後`);
    await advance(5_000);
    assert.equal(sounding(), 0, `${ms}ミリ秒で閉じた後`);
    assert.deepEqual(
      heard(state.step!.startedAt).filter(({ at }) => at > ms),
      [],
      `${ms}ミリ秒より後の音は鳴らない`,
    );
  }
});

test("途中で画面が隠れると、鳴っている音と、これから鳴る音が止まる", async () => {
  const hidden = vi.spyOn(document, "hidden", "get");
  // 0.5秒は GRAND SEVEN の音の前、1.5秒は鳴っている途中。
  for (const ms of [1_500, 500]) {
    cleanup();
    resetSounds();
    hidden.mockReturnValue(false);
    await openScreen();
    const state = stateOf(draw("n07", { result: "grandSeven" }));
    await receive(state);
    await advance(ms);
    if (ms === 1_500) assert.ok(sounding() > 0, "隠れる前は鳴っている");
    hidden.mockReturnValue(true);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    assert.equal(sounding(), 0, `${ms}ミリ秒で隠れた直後`);
    await advance(5_000);
    assert.equal(sounding(), 0, `${ms}ミリ秒で隠れた後`);
    assert.deepEqual(
      heard(state.step!.startedAt).filter(({ at }) => at > ms),
      [],
      `${ms}ミリ秒より後の音は鳴らない`,
    );
  }
});

test("次の出来事が始まっても、鳴っている音は止まらない", async () => {
  await openScreen();
  const seven = draw("n07", { result: "grandSeven" });
  const state = stateOf(seven);
  await receive(state);
  await advance(grandSevenEffectMs(seven));
  const before = uncut();
  assert.ok(sounding() > 0, "GRAND SEVEN の音は、出来事の長さより長い");
  await receive(stateOf({ type: "roundStart", round: 4, bets: [] }));
  assert.equal(uncut(), before, "音のない出来事");
  await receive(stateOf(draw("n02")));
  await advance(TAIL_MS);
  assert.equal(uncut(), before + expected(["card", 0]).length, "音のある出来事");
});

test("最後の勝敗発表では、勝った時と負けた時に、ほかのゲームと同じ勝敗の音が鳴る", async () => {
  for (const [win, name] of [
    [true, "YOU WIN"],
    [false, "YOU LOSE"],
  ] as const) {
    cleanup();
    resetSounds();
    // ほかのゲームの結果画面が使う部品を、そのまま鳴らした音を手本にする。
    const sample = new FakeAudioContext();
    void sample.resume();
    playMatchOutcome(sample as unknown as AudioContext, win, 0);
    const same = heard(Date.now());
    assert.ok(same.length > 0, name);

    await openScreen();
    resetSounds();
    const finishedAt = Date.now();
    await receive(
      makeState({
        phase: "finished",
        finishedAt,
        players: [
          player("red", "AOI", { rank: win ? 1 : 2 }),
          player("blue", "MIDORI", { rank: win ? 2 : 1 }),
        ],
      }),
    );
    assert.ok(screen.getByRole("status", { name }), name);
    assert.deepEqual(heard(finishedAt), same, name);
  }
});

test("画面を押してから試合の音と勝敗の音まで、AudioContext は1つだけ使う", async () => {
  let made = 0;
  vi.stubGlobal(
    "AudioContext",
    class extends FakeAudioContext {
      constructor() {
        super();
        made++;
      }
    },
  );
  await openScreen();
  await press();
  assert.deepEqual(await play(draw("n02")), expected(["card", 0]), "試合の音");

  resetSounds();
  const finishedAt = Date.now();
  await receive(
    makeState({
      phase: "finished",
      finishedAt,
      players: [player("red", "AOI", { rank: 1 }), player("blue", "MIDORI", { rank: 2 })],
    }),
  );
  assert.ok(heard(finishedAt).length > 0, "勝敗の音");
  assert.equal(made, 1);
});
