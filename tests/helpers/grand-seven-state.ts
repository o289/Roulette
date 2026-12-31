// GRAND SEVEN の公開状態の見本(型は共有の型の契約)。
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import type { GrandSevenEvent, GrandSevenStep } from "../../shared/games/grand-seven/events.ts";
import type {
  GrandSevenDealer,
  GrandSevenPublicPlayer,
  GrandSevenPublicState,
} from "../../shared/games/grand-seven/protocol.ts";

export const card = (id: string, face: GrandSevenFace) => ({ id, face });

const emptyHand = () => ({
  numbers: [],
  bonuses: [],
  double: null,
  secondChance: null,
  bustCard: null,
});

export function player(
  id: GrandSevenPublicPlayer["id"],
  changes: Partial<GrandSevenPublicPlayer> = {},
): GrandSevenPublicPlayer {
  return {
    ...emptyHand(),
    id,
    name: id,
    connected: true,
    balance: 4_500,
    bet: 500,
    autoBet: 500,
    totalBet: 500,
    actions: [],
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

export const dealer = (changes: Partial<GrandSevenDealer> = {}): GrandSevenDealer => ({
  ...emptyHand(),
  hole: null,
  total: 0,
  status: "waiting",
  ...changes,
});

export const step = (
  seq: number,
  event: GrandSevenEvent,
  startedAt = 1_000_000,
): GrandSevenStep => ({
  seq,
  startedAt,
  event,
});

export function publicState(changes: Partial<GrandSevenPublicState> = {}): GrandSevenPublicState {
  return {
    gameId: "game-1",
    serverTime: 1_000_000,
    host: "red",
    me: "red",
    phase: "turn",
    round: 1,
    settings: { initialChips: 5_000, rounds: 7, turnSeconds: 30 },
    order: ["red", "blue", "green"],
    active: "red",
    decision: 1,
    readyAt: 1_000_000,
    deadline: null,
    deck: { player: 80, dealer: 40 },
    discard: 0,
    players: [player("red"), player("blue"), player("green")],
    dealer: dealer(),
    step: null,
    mine: { pendingBet: 0, canBet: false, maxBet: 0, canDraw: false, canCashOut: false },
    ...changes,
  };
}
