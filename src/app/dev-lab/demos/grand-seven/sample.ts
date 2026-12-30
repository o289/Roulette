import type { GrandSevenFace } from "../../../../../shared/games/grand-seven/cards.ts";
import type { GrandSevenEvent } from "../../../../../shared/games/grand-seven/events.ts";
import type {
  GrandSevenPublicPlayer,
  GrandSevenPublicState,
} from "../../../../../shared/games/grand-seven/protocol.ts";

// GRAND SEVEN の確認画面で使う、見本の状態と出来事。

export const OWNERS = ["red", "blue", "green", "black", "gold", "purple"] as const;
export type Owner = (typeof OWNERS)[number];

const card = (id: string, face: GrandSevenFace) => ({ id, face });
const cards = (prefix: string, faces: readonly GrandSevenFace[]) =>
  faces.map((face, i) => card(`${prefix}-${i}`, face));

function player(id: Owner, changes: Partial<GrandSevenPublicPlayer>): GrandSevenPublicPlayer {
  return {
    id,
    name: id,
    connected: true,
    numbers: [],
    bonuses: [],
    double: null,
    secondChance: null,
    bustCard: null,
    actions: [],
    balance: 4_500,
    bet: 500,
    autoBet: 500,
    totalBet: 500,
    frozen: false,
    pendingFlipThree: 0,
    status: "playing",
    multiplier: 1,
    payout: 0,
    result: null,
    received: 0,
    rank: 1,
    ...changes,
  };
}

/** デザイン案の盤面(左から2番目の席が6枚そろえたところ)。 */
export function sampleState(count = 6): GrandSevenPublicState {
  const players = [
    player("red", { numbers: cards("p1", ["n09", "n04"]) }),
    player("blue", {
      numbers: cards("p2", ["n03", "n12", "n07", "n10", "n05", "n01"]),
      bonuses: [card("p2-plus", "plus04")],
      double: card("p2-x2", "times2"),
      bet: 5_000,
      autoBet: 500,
    }),
    player("green", {
      numbers: cards("p3", ["n11"]),
      secondChance: card("p3-second", "second"),
      bet: 1_000,
      autoBet: 1_000,
    }),
    player("black", {
      numbers: cards("p4", ["n08", "n02", "n13"]),
      actions: [card("p4-freeze", "freeze")],
      frozen: true,
    }),
    player("gold", {
      numbers: cards("p5", ["n06", "n00", "n12", "n09"]),
      bonuses: [card("p5-plus", "plus06")],
      bet: 2_500,
      autoBet: 500,
    }),
    player("purple", {}),
  ].slice(0, count);
  return {
    gameId: "lab",
    serverTime: 0,
    host: "red",
    me: "blue",
    phase: "drawing",
    round: 3,
    settings: { initialChips: 5_000, rounds: 7, turnSeconds: 30 },
    order: OWNERS.slice(0, count),
    active: null,
    decision: 1,
    readyAt: 0,
    deadline: null,
    deck: { player: 107, dealer: 40 },
    discard: 6,
    players,
    dealer: {
      numbers: [card("d-0", "n10")],
      bonuses: [card("d-plus", "plus04")],
      double: null,
      secondChance: null,
      bustCard: null,
      hole: { id: "d-hole", face: null },
      total: 14,
      status: "waiting",
    },
    step: null,
    mine: { pendingBet: 0, canBet: false, maxBet: 0, canDraw: false, canCashOut: false },
  };
}

export type Scenario = { state: GrandSevenPublicState; event: GrandSevenEvent };

function scenario(
  edit: (
    state: GrandSevenPublicState,
    of: (id: Owner) => GrandSevenPublicPlayer,
  ) => GrandSevenEvent,
): Scenario {
  const state = sampleState();
  const event = edit(state, (id) => state.players.find((p) => p.id === id)!);
  return { state, event };
}

type DrawChanges = Partial<Extract<GrandSevenEvent, { type: "draw" }>>;
const draw = (
  to: Owner | "dealer",
  face: GrandSevenFace,
  changes: DrawChanges = {},
): Extract<GrandSevenEvent, { type: "draw" }> => ({
  type: "draw",
  to,
  source: "turn",
  card: card("new", face),
  result: "kept",
  ...changes,
});

export const CARD_SCENARIOS: Record<string, () => Scenario> = {
  配布: () =>
    scenario((_s, of) => {
      of("red").numbers.push(card("new", "n08"));
      return draw("red", "n08", { source: "deal" });
    }),
  数字を引く: () =>
    scenario((_s, of) => {
      of("green").numbers.push(card("new", "n06"));
      return draw("green", "n06");
    }),
  "加算 +8": () =>
    scenario((_s, of) => {
      of("green").bonuses.push(card("new", "plus08"));
      return draw("green", "plus08");
    }),
  "×2": () =>
    scenario((_s, of) => {
      of("gold").double = card("new", "times2");
      return draw("gold", "times2");
    }),
  FREEZE: () =>
    scenario((_s, of) => {
      Object.assign(of("green"), { frozen: true, actions: [card("new", "freeze")] });
      return draw("green", "freeze");
    }),
  "配布の FREEZE(全員)": () =>
    scenario((s) => {
      for (const p of s.players) p.frozen = true;
      s.discard += 1;
      return draw("dealer", "freeze", { source: "deal", result: "discarded" });
    }),
  "FLIP THREE 開始": () =>
    scenario((_s, of) => {
      Object.assign(of("gold"), { actions: [card("new", "three")], pendingFlipThree: 1 });
      return { type: "flipThreeStart", to: "gold" };
    }),
  "FLIP THREE 終わり": () => scenario(() => ({ type: "flipThreeEnd", to: "gold", aborted: false })),
  "SECOND CHANCE": () =>
    scenario((s, of) => {
      of("green").secondChance = null;
      s.discard += 2;
      return draw("green", "n11", { result: "secondChance", used: card("p3-second", "second") });
    }),
  BUST: () =>
    scenario((_s, of) => {
      Object.assign(of("gold"), { status: "bust", bustCard: card("new", "n09") });
      return draw("gold", "n09", { result: "bust" });
    }),
  "GRAND SEVEN": () =>
    scenario((_s, of) => {
      of("blue").numbers.push(card("new", "n02"));
      of("blue").status = "grandSeven";
      return draw("blue", "n02", { result: "grandSeven" });
    }),
  "CASH OUT": () =>
    scenario((_s, of) => {
      of("black").status = "cashedOut";
      return { type: "cashOut", owner: "black", multiplier: 23, payout: 11_500 };
    }),
  ディーラーの公開: () =>
    scenario((s) => {
      s.dealer.numbers.push(card("d-hole", "n05"));
      s.dealer.hole = null;
      return { type: "dealerReveal", card: card("d-hole", "n05"), result: "kept" };
    }),
  公開が加算: () =>
    scenario((s) => {
      s.dealer.bonuses.push(card("d-hole", "plus08"));
      s.dealer.hole = null;
      return { type: "dealerReveal", card: card("d-hole", "plus08"), result: "kept" };
    }),
  "公開が×2": () =>
    scenario((s) => {
      s.dealer.double = card("d-hole", "times2");
      s.dealer.hole = null;
      return { type: "dealerReveal", card: card("d-hole", "times2"), result: "kept" };
    }),
  "公開で SECOND CHANCE": () =>
    scenario((s) => {
      s.dealer.hole = null;
      s.discard += 2;
      return {
        type: "dealerReveal",
        card: card("d-hole", "n10"),
        result: "secondChance",
        used: card("d-second", "second"),
      };
    }),
  ディーラーが引く: () =>
    scenario((s) => {
      s.dealer.numbers.push(card("new", "n08"));
      return draw("dealer", "n08", { source: "dealer" });
    }),
  "ディーラーの BUST": () =>
    scenario((s) => {
      Object.assign(s.dealer, { hole: null, status: "bust", bustCard: card("new", "n10") });
      return draw("dealer", "n10", { source: "dealer", result: "bust" });
    }),
};

export const CHIP_SCENARIOS: Record<string, () => Scenario> = {
  自動BET: () =>
    scenario((s) => {
      for (const p of s.players) Object.assign(p, emptyHand(), { bet: 500, autoBet: 500 });
      return {
        type: "roundStart",
        round: 4,
        bets: s.players.map((p) => ({ owner: p.id, amount: 500 })),
      };
    }),
  追加BET: () =>
    scenario((_s, of) => {
      of("gold").numbers.push(card("new", "n04"));
      return draw("gold", "n04", { addBet: 2_000 });
    }),
  "BUST の回収": CARD_SCENARIOS.BUST!,
  "清算(支払い・返却・回収)": () =>
    scenario((s) => {
      s.phase = "settlement";
      return {
        type: "settlement",
        results: [
          { owner: "red", result: "push", received: 500 },
          { owner: "blue", result: "win", received: 40_000 },
          { owner: "green", result: "lose", received: 0 },
          { owner: "black", result: "win", received: 11_500 },
          { owner: "gold", result: "lose", received: 0 },
        ],
      };
    }),
  勝利: () =>
    scenario((s) => {
      s.phase = "finished";
      return { type: "finished", winners: ["blue"] };
    }),
  上限の額のBET: () =>
    scenario((s) => {
      for (const p of s.players)
        Object.assign(p, { bet: 999_000_000_000_000, autoBet: 99_900_000_000_000 });
      return { type: "flipThreeEnd", to: "red", aborted: false };
    }),
};

const emptyHand = () => ({
  numbers: [],
  bonuses: [],
  double: null,
  secondChance: null,
  actions: [],
  frozen: false,
});
