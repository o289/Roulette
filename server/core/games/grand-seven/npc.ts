import type { NpcPersonality } from "../../../../shared/games/common/npc.ts";
import { numberValue, type GrandSevenFace } from "../../../../shared/games/grand-seven/cards.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import { ADD_BET_NUMBERS, MIN_BET } from "../../../../shared/games/grand-seven/rules.ts";
import { AUTO_AMOUNT_UNIT, floorToUnit } from "../../../../shared/games/common/state/chip-model.ts";
import { deckComposition } from "./deck.ts";

// export が4つあるのは、どれも「NPC がどう選ぶか」の1つの役割だから。
// 性格の数値と、判断が使うカードの数え方は、判断と一緒に読み、調整する。

/**
 * GRAND SEVEN の NPC の、性格ごとの数値。
 * risk は NPC_RISK_ORDER の順に大きくする。ゲームに必要な数値は、ここに足す。
 *
 * - risk: 目標の倍率に届いた後も引く、重複の確率の上限
 * - chase: 目標に届くまで引く、重複の確率の上限
 * - margin: ディーラーの合計の見込みに足して、目標の倍率にする
 * - seven: 数字6種類の時に、上限に足す(GRAND SEVEN を重く見る度合い)
 * - addLimit: 追加BETする、重複の確率の上限
 * - addShare: 追加BETの額の、所持に対する割合
 */
export const NPC_TRAITS = {
  cautious: { risk: 0.08, chase: 0.4, margin: -6, seven: 0, addLimit: 0.1, addShare: 0.1 },
  balanced: { risk: 0.18, chase: 0.5, margin: 2, seven: 0.1, addLimit: 0.25, addShare: 0.2 },
  strategic: { risk: 0.2, chase: 0.5, margin: 0, seven: 0.1, addLimit: 0.3, addShare: 0.25 },
  aggressive: { risk: 0.3, chase: 0.6, margin: 10, seven: 0.2, addLimit: 0.45, addShare: 0.4 },
  gambler: { risk: 0.65, chase: 0.8, margin: 20, seven: 0.25, addLimit: 0.65, addShare: 0.6 },
} satisfies Record<NpcPersonality, Record<string, number>>;

/** ディーラーが止まる時の、合計の見込み。 */
const DEALER_ESTIMATE = 34;

type Seen = { playerCount: number; seen: readonly GrandSevenFace[] };

/** 開始の人数で決まる山札から、公開された札を引いた残り(要件66)。 */
export function remainingCards({ playerCount, seen }: Seen) {
  const counts = deckComposition(playerCount);
  for (const face of seen) counts[face] = Math.max(0, (counts[face] ?? 0) - 1);
  return counts;
}

/** 次の1枚が、持っている数字と重なる確率。seen は自分の手札も含む。 */
export function duplicateChance({
  playerCount,
  held,
  seen,
}: Seen & { held: readonly GrandSevenFace[] }) {
  const counts = remainingCards({ playerCount, seen });
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  let same = 0;
  for (const face of new Set(held)) if (numberValue(face) !== null) same += counts[face] ?? 0;
  return total ? same / total : 0;
}

/** 戦略型が、表のカード、残りラウンド、ほかの人の所持から決める、攻め方の調整。 */
function strategy(view: GrandSevenPublicState) {
  const worth = ({ balance, bet }: { balance: number; bet: number }) => balance + bet;
  const mine = worth(view.players.find(({ id }) => id === view.me)!);
  const rival = Math.max(...view.players.filter(({ id }) => id !== view.me).map(worth));
  // 表のカードが大きいほど、ディーラーの合計も大きくなると見込む。
  const estimate = 28 + Math.min(12, view.dealer.total);
  if (rival > mine * 1.5 || (view.round >= view.settings.rounds && rival >= mine))
    return { estimate, goal: 10, risk: 0.15 };
  if (mine > rival * 1.5) return { estimate, goal: -6, risk: -0.1 };
  return { estimate, goal: 0, risk: 0 };
}

/** 本人向けの公開状態と、公開された札の履歴だけで選ぶ。 */
export function decideGrandSeven(
  view: GrandSevenPublicState,
  seen: readonly GrandSevenFace[],
): { type: "draw" | "cashOut"; addBet: number } {
  const me = view.players.find(({ id }) => id === view.me)!;
  const personality = me.npc!.personality;
  const trait = NPC_TRAITS[personality];
  const chance = me.secondChance
    ? 0
    : duplicateChance({
        playerCount: view.players.length,
        held: me.numbers.map(({ face }) => face),
        seen,
      });
  const adjust =
    personality === "strategic" ? strategy(view) : { estimate: DEALER_ESTIMATE, goal: 0, risk: 0 };
  const goal = adjust.estimate + trait.margin + adjust.goal;
  const limit =
    (me.multiplier < goal ? trait.chase : trait.risk) +
    adjust.risk +
    (me.numbers.length === ADD_BET_NUMBERS ? trait.seven : 0);
  if (view.mine.canCashOut && chance > limit) return { type: "cashOut", addBet: 0 };
  const adds = view.mine.canBet && chance <= trait.addLimit + adjust.risk;
  return {
    type: "draw",
    addBet: adds
      ? Math.max(MIN_BET, floorToUnit(me.balance * trait.addShare, AUTO_AMOUNT_UNIT))
      : 0,
  };
}
