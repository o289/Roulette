import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenCard, GrandSevenFace } from "../../../../shared/games/grand-seven/cards.ts";
import type {
  GrandSevenResult,
  GrandSevenSeat,
  GrandSevenStep,
} from "../../../../shared/games/grand-seven/events.ts";
import type {
  GrandSevenDealer,
  GrandSevenHand,
  GrandSevenPhase,
  GrandSevenPublicPlayer,
} from "../../../../shared/games/grand-seven/protocol.ts";
import { AUTO_BET_PERCENT, MIN_BET } from "../../../../shared/games/grand-seven/rules.ts";
import type { GrandSevenSettings } from "../../../../shared/games/grand-seven/settings.ts";
import { createPlayerDeck } from "./deck.ts";

export type MatchPlayer = GrandSevenHand &
  Pick<
    GrandSevenPublicPlayer,
    "id" | "name" | "npc" | "balance" | "bet" | "autoBet" | "totalBet" | "status"
  > & {
    actions: GrandSevenCard[];
    frozen: boolean;
    pendingFlipThree: number;
    result: GrandSevenResult | null;
    received: number;
    /** 未確定の追加BETを、積んだ順に持つ。本人にだけ合計を見せる。 */
    pendingChips: number[];
  };

export type MatchDealer = GrandSevenHand & {
  /** 裏の札。公開するまで、中身は配らない。 */
  hole: GrandSevenCard | null;
  status: GrandSevenDealer["status"];
  pendingFlipThree: number;
};

/** 試合の状態。保存できるように、値だけで持つ。 */
export type Match = {
  gameId: string;
  settings: GrandSevenSettings;
  round: number;
  phase: GrandSevenPhase;
  /** ラウンドの中の、大きな区切り。 */
  stage: "deal" | "turns" | "dealer" | "settled" | "over";
  players: MatchPlayer[];
  order: ChipOwner[];
  dealer: MatchDealer;
  /** 次に引く札が先頭。 */
  decks: { player: GrandSevenFace[]; dealer: GrandSevenFace[] };
  discard: number;
  /** このラウンドで、プレイヤーの山札から公開された札。NPC が数える(要件66)。 */
  seen: GrandSevenFace[];
  /** 進行中の FLIP THREE。 */
  flip: { seat: GrandSevenSeat; left: number } | null;
  /** このラウンドで引いた枚数(札の識別子に使う)。 */
  cards: number;
  /** 最初の1枚を配り終えた人数。 */
  dealt: number;
  step: GrandSevenStep | null;
  decision: number;
  active: GrandSevenSeat | null;
  readyAt: number;
  deadline: number | null;
  finishedAt?: number;
};

export type MatchSeat = { id: ChipOwner; name: string; npc?: NonNullable<MatchPlayer["npc"]> };

const emptyHand = (): GrandSevenHand => ({
  numbers: [],
  bonuses: [],
  double: null,
  secondChance: null,
  bustCard: null,
});

/** 前のラウンドを消して、山札と行動順を作り直し、全員が自動BETする。出来事は呼ぶ側が出す。 */
export function startRound(match: Match, random: () => number) {
  const count = match.players.length;
  match.round++;
  match.stage = "deal";
  match.decks = {
    player: createPlayerDeck(count, random),
    dealer: createPlayerDeck(count, random),
  };
  match.discard = 0;
  match.seen = [];
  match.flip = null;
  match.cards = 0;
  match.dealt = 0;
  match.dealer = { ...emptyHand(), hole: null, status: "waiting", pendingFlipThree: 0 };
  const order = match.players.map(({ id }) => id);
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other]!, order[index]!];
  }
  match.order = order;
  return match.players.map((player) => {
    // 不足分は場が補い、後で回収しない(要件12)。
    // 掛けてから割ると、上限の近くで整数の精度を超えるので、割合の逆数で割る。
    const amount = Math.max(MIN_BET, Math.floor(player.balance / (100 / AUTO_BET_PERCENT)));
    Object.assign(player, emptyHand(), {
      actions: [],
      frozen: false,
      pendingFlipThree: 0,
      status: "playing",
      result: null,
      received: 0,
      pendingChips: [],
      balance: Math.max(0, player.balance - amount),
      bet: amount,
      autoBet: amount,
      totalBet: player.totalBet + amount,
    });
    return { owner: player.id, amount };
  });
}

export function createMatch(
  gameId: string,
  settings: GrandSevenSettings,
  seats: readonly MatchSeat[],
): Match {
  return {
    gameId,
    settings: { ...settings },
    round: 0,
    phase: "dealing",
    stage: "deal",
    players: seats.map((seat) => ({
      ...seat,
      ...emptyHand(),
      balance: settings.initialChips,
      bet: 0,
      autoBet: 0,
      totalBet: 0,
      status: "playing",
      actions: [],
      frozen: false,
      pendingFlipThree: 0,
      result: null,
      received: 0,
      pendingChips: [],
    })),
    order: [],
    dealer: { ...emptyHand(), hole: null, status: "waiting", pendingFlipThree: 0 },
    decks: { player: [], dealer: [] },
    discard: 0,
    seen: [],
    flip: null,
    cards: 0,
    dealt: 0,
    step: null,
    decision: 0,
    active: null,
    readyAt: 0,
    deadline: null,
  };
}
