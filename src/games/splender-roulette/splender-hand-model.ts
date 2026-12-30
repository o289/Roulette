import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import { actionCost } from "../../../shared/games/splender-roulette/free-action.ts";
import {
  UPGRADE_COINS,
  type SplenderPublicPlayer,
  type SplenderPublicState,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardFace, CardGemKind } from "../../../shared/games/splender-roulette/card-face.ts";
import { splenderCardPayment } from "./splender-card-payment.ts";

export type ReservedSlot = {
  card: CardFace;
  gems: Array<{ kind: CardGemKind; count: number }>;
  note: string;
  buyable: boolean;
};

export type ReservedHand = { count: number; slots: Array<ReservedSlot | null> };

export type DiscountUpgrade = {
  stage: number;
  discount: number;
  nextDiscount: number | null;
  price: number | null;
  reason: string | null;
  reserved: Array<{
    card: CardFace;
    gems: Array<{ kind: CardGemKind; before: number; after: number }>;
  }>;
};

const RESERVE_LIMIT = 3;

function reservedSlot(card: CardFace, player: SplenderPublicPlayer): ReservedSlot {
  // 予約済みのカードは、コインがかからない。万能宝石は、このカードだけに使う前提で判定する。
  const quote = splenderCardPayment(card, player, {}, true);
  const shortage = quote.wild - player.balance.wild;
  return {
    card,
    gems: quote.rows
      .filter(({ needed }) => needed > 0)
      .map(({ kind, needed }) => ({ kind, count: needed })),
    note:
      shortage > 0
        ? `宝石があと${shortage}個不足`
        : quote.wild > 0
          ? `万能${quote.wild}個で購入できます`
          : "購入できます",
    buyable: shortage <= 0,
  };
}

/** 手番の画面の「予約カード」の欄。自分の手番でアクションを選ぶ時だけ出し、それ以外は null。 */
export function splenderReservedHand(
  state: SplenderPublicState,
  connecting: boolean,
): ReservedHand | null {
  const me = state.players.find(({ id }) => id === state.me);
  if (!me || connecting || state.phase !== "choosing" || state.active !== state.me) return null;
  const slots = me.reserved.flatMap((entry) =>
    "card" in entry ? [reservedSlot(entry.card, me)] : [],
  );
  return {
    count: slots.length,
    slots: Array.from({ length: RESERVE_LIMIT }, (_, index) => slots[index] ?? null),
  };
}

export function splenderDiscountUpgrade(
  player: SplenderPublicPlayer,
  freeLimit = 0,
): DiscountUpgrade {
  const stage = player.discountStage;
  const listed = UPGRADE_COINS[stage];
  // 次の強化で実際に払う額。タダなら 0。
  const price = listed === undefined ? null : actionCost(listed, freeLimit);
  const shortage = price === null ? 0 : price - purseTotal(player.balance.coin);
  const upgraded = { ...player, discountStage: stage + 1 };
  return {
    stage,
    discount: stage + 1,
    nextDiscount: price === null ? null : stage + 2,
    price,
    reason:
      price === null
        ? "これ以上は強化できません"
        : shortage > 0
          ? `コインが足りません ― あと ${shortage.toLocaleString("ja-JP")} コイン`
          : null,
    reserved:
      price === null
        ? []
        : player.reserved.flatMap((entry) => {
            if (!("card" in entry)) return [];
            const after = splenderCardPayment(entry.card, upgraded, {}, true).rows;
            const gems = splenderCardPayment(entry.card, player, {}, true).rows.flatMap(
              ({ kind, needed }, index) =>
                needed > 0 ? [{ kind, before: needed, after: after[index].needed }] : [],
            );
            return [{ card: entry.card, gems }];
          }),
  };
}
