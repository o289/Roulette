import type {
  GrandSevenCard,
  GrandSevenFace,
} from "../../../../../shared/games/grand-seven/cards.ts";
import type {
  GrandSevenPublicPlayer,
  GrandSevenPublicState,
} from "../../../../../shared/games/grand-seven/protocol.ts";
import { DEFAULT_GRAND_SEVEN_SETTINGS } from "../../../../../shared/games/grand-seven/settings.ts";
import type { ChipOwner } from "../../../../../shared/games/common/state/chip-model.ts";
import { MATCH_OUTCOME_MS } from "../../../../../shared/round-timing.ts";

export const SCENARIOS = [
  "待機",
  "自分の番",
  "追加BET",
  "FLIP THREE受付",
  "ディーラー公開",
  "大きな数",
  "最終結果",
] as const;
export type Scenario = (typeof SCENARIOS)[number];

const cards = (...faces: GrandSevenFace[]): GrandSevenCard[] =>
  faces.map((face, index) => ({ id: `${face}-${index}`, face }));

function player(
  id: ChipOwner,
  name: string,
  multiplier: number,
  rank: number,
  over: Partial<GrandSevenPublicPlayer> = {},
): GrandSevenPublicPlayer {
  return {
    id,
    name,
    connected: true,
    numbers: [],
    bonuses: [],
    double: null,
    secondChance: null,
    bustCard: null,
    balance: 48_200 - rank * 1_300,
    bet: 1_200,
    autoBet: 1_200,
    totalBet: 9_800,
    actions: [],
    frozen: false,
    pendingFlipThree: 0,
    status: "playing",
    multiplier,
    payout: multiplier * 1_200,
    result: null,
    received: 0,
    rank,
    ...over,
  };
}

export function grandSevenScenario(
  name: Exclude<Scenario, "待機">,
  now: number,
): GrandSevenPublicState {
  const big = name === "大きな数" ? 1_234_567_890 : 1;
  const players = [
    player("red", "PLAYER 01", 13, 4, { status: "cashedOut" }),
    player("blue", "PLAYER 02", 84, 2, {
      numbers: cards("n03", "n12", "n07", "n10", "n05", "n01"),
      bonuses: cards("plus04"),
      double: cards("times2")[0]!,
      secondChance: cards("second")[0]!,
      balance: 48_200 * big,
      payout: 101_000 * big,
    }),
    player("green", "PLAYER 03", 11, 5),
    player("black", "NPC 01", 23, 3, {
      npc: { number: 1, personality: "cautious" },
      frozen: true,
    }),
    player("gold", "NPC 02", 33, 1, { npc: { number: 2, personality: "gambler" } }),
    player("purple", "NPC 03", 0, 6, {
      npc: { number: 3, personality: "strategic" },
      status: "bust",
    }),
  ];
  const state: GrandSevenPublicState = {
    gameId: "demo",
    serverTime: now,
    host: "blue",
    me: "blue",
    phase: "turn",
    round: 3,
    settings: DEFAULT_GRAND_SEVEN_SETTINGS,
    order: players.map(({ id }) => id),
    active: "blue",
    decision: 1,
    readyAt: now,
    deadline: now + 21_000,
    deck: { player: 61, dealer: 87 },
    discard: 12,
    players,
    dealer: {
      numbers: cards("n10"),
      bonuses: cards("plus04"),
      double: null,
      secondChance: null,
      bustCard: null,
      hole: { id: "hole", face: null },
      total: 14,
      status: "waiting",
    },
    step: null,
    mine: { pendingBet: 0, canBet: true, maxBet: 48_200, canDraw: true, canCashOut: true },
  };
  if (name === "追加BET")
    return { ...state, mine: { ...state.mine, pendingBet: 1_250, canCashOut: false } };
  if (name === "FLIP THREE受付")
    return {
      ...state,
      phase: "flipThreeBet",
      deadline: now + 15_000,
      mine: { ...state.mine, canCashOut: false },
    };
  if (name === "ディーラー公開")
    return {
      ...state,
      phase: "dealer",
      active: "dealer",
      deadline: null,
      dealer: {
        ...state.dealer,
        numbers: cards("n10", "n07", "n09", "n08"),
        secondChance: cards("second")[0]!,
        hole: null,
        total: 38,
        status: "stood",
      },
      mine: { ...state.mine, canBet: false, canDraw: false, canCashOut: false },
    };
  if (name === "最終結果")
    return { ...state, phase: "finished", deadline: null, finishedAt: now - MATCH_OUTCOME_MS };
  return state;
}
