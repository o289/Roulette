import {
  CHIP_PLAYER_NUMBERS,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenFace } from "../../../../shared/games/grand-seven/cards.ts";
import { grandSevenEffectMs } from "../../../../shared/games/grand-seven/effect-timing.ts";
import type {
  GrandSevenEvent,
  GrandSevenSeat,
  GrandSevenStep,
} from "../../../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import { CARD_ALLOCATION, type CardPoint } from "../../common/scene/card-motion.ts";
import type { BetKind, CardZone } from "../scene/layout.ts";

// 出来事を、時刻つきの動きにする(画面と3Dに依存しない)。
// 状態は出来事を適用した後の形なので、最後の形(`final`)は状態だけから決まる。

/** 動きの始まりと終わりの場所。座標への変換は3D画面が行う。 */
export type Place = {
  at: "playerDeck" | "dealerDeck" | "center" | "discard" | "tray" | "seat" | "bet" | "player";
  seat?: GrandSevenSeat;
  /** 席の番号(0〜5)。ディーラーにはない。 */
  seatIndex?: number;
  zone?: CardZone;
  index?: number;
  kind?: BetKind;
};
export type CardMove = {
  kind: "card";
  id: string;
  face: GrandSevenFace | null;
  from: Place;
  to: Place;
  startMs: number;
  endMs: number;
  /** 動き始めと終わりの向き。 */
  fromFaceUp: boolean;
  faceUp: boolean;
  /** 動き終わりの大きさ(置いた札は1、大きく見せる時は1より大きい)。 */
  scale: number;
};
export type ChipMove = {
  kind: "chip";
  from: Place;
  to: Place;
  amount: number;
  color: ChipOwner;
  startMs: number;
  endMs: number;
  /** この時刻から見せる(置き場にあるチップは最初から)。 */
  showFromMs: number;
};
export type EffectName =
  | "bonus"
  | "double"
  | "freeze"
  | "flipThree"
  | "secondChance"
  | "bust"
  | "grandSeven"
  | "cashOut"
  | "win"
  | "push"
  | "lose";
export type Effect = { name: EffectName; seat: GrandSevenSeat; startMs: number; endMs: number };
export type PlacedCard = {
  id: string;
  face: GrandSevenFace | null;
  seat: GrandSevenSeat;
  seatIndex?: number;
  zone: CardZone;
  index: number;
  gray: boolean;
};
export type PlacedChips = {
  seat: ChipOwner;
  seatIndex: number;
  kind: "bet" | "add";
  amount: number;
};
export type FinalLayout = { cards: PlacedCard[]; chips: PlacedChips[] };
export type CuePlan = {
  durationMs: number;
  moves: (CardMove | ChipMove)[];
  effects: Effect[];
  final: FinalLayout;
};

/** BET は赤、追加BET は青のチップ。 */
export const BET_CHIP_COLORS: Record<BetKind, ChipOwner> = {
  bet: "red",
  add: "blue",
  payout: "gold",
};

const seatIndexOf = (owner: ChipOwner) => CHIP_PLAYER_NUMBERS[owner] - 1;
const seatFields = (seat: GrandSevenSeat) =>
  seat === "dealer" ? { seat } : { seat, seatIndex: seatIndexOf(seat) };

/** 状態のとおりの置き方。`event` は、BETを置き場に残すかを決める。 */
export function finalLayout(
  state: GrandSevenPublicState,
  event?: GrandSevenEvent["type"],
): FinalLayout {
  const { dealer } = state;
  const hands = [
    ...state.players.map((hand) => ({
      seat: hand.id as GrandSevenSeat,
      hand,
      actions: hand.actions,
      hole: null,
    })),
    { seat: "dealer" as const, hand: dealer, actions: [], hole: dealer.hole },
  ];
  const cards = hands.flatMap(({ seat, hand, actions, hole }) => {
    const zones = {
      number: [...hand.numbers, ...(hand.bustCard ? [hand.bustCard] : []), ...(hole ? [hole] : [])],
      bonus: [...hand.bonuses, ...(hand.double ? [hand.double] : [])],
      second: hand.secondChance ? [hand.secondChance] : [],
      action: actions,
    };
    return (Object.keys(zones) as CardZone[]).flatMap((zone) =>
      zones[zone].map(({ id, face }, index) => ({
        id,
        face,
        ...seatFields(seat),
        zone,
        index,
        gray: hand.status === "bust",
      })),
    );
  });
  const cleared = event
    ? event === "settlement" || event === "finished"
    : state.phase === "settlement" || state.phase === "finished";
  const chips = cleared
    ? []
    : state.players
        .filter((player) => player.status !== "bust")
        .flatMap((player) => {
          const bet = Math.min(player.autoBet, player.bet);
          const pending = player.id === state.me ? state.mine.pendingBet : 0;
          return (
            [
              ["bet", bet],
              ["add", player.bet - bet + pending],
            ] as const
          )
            .filter(([, amount]) => amount > 0)
            .map(([kind, amount]) => ({
              seat: player.id,
              seatIndex: seatIndexOf(player.id),
              kind,
              amount,
            }));
        });
  return { cards, chips };
}

export function planCue(
  state: GrandSevenPublicState,
  step: GrandSevenStep,
  playback?: { now: number; reducedMotion: boolean },
): CuePlan {
  const { event } = step;
  const durationMs = grandSevenEffectMs(event);
  const final = finalLayout(state, event.type);
  const moves: CuePlan["moves"] = [];
  const effects: Effect[] = [];
  /** 長さに対する割合を、時刻にする。 */
  const at = (ratio: number) => Math.round(durationMs * ratio);

  const effect = (name: EffectName, seat: GrandSevenSeat, from = 0, to = 1) =>
    effects.push({ name, seat, startMs: at(from), endMs: at(to) });
  const slotOf = (id: string, seat: GrandSevenSeat, fallback: CardZone = "number"): Place => {
    const card = final.cards.find((c) => c.id === id);
    return {
      at: "seat",
      ...seatFields(seat),
      zone: card?.zone ?? fallback,
      index: card?.index ?? 0,
    };
  };
  const betPlace = (seat: ChipOwner, kind: BetKind): Place => ({
    at: "bet",
    ...seatFields(seat),
    kind,
  });
  const chip = (
    from: Place,
    to: Place,
    amount: number,
    kind: BetKind,
    startMs: number,
    endMs: number,
    showFromMs = from.at === "bet" ? 0 : startMs,
  ) => {
    if (amount > 0)
      moves.push({
        kind: "chip",
        from,
        to,
        amount,
        color: BET_CHIP_COLORS[kind],
        startMs,
        endMs,
        showFromMs,
      });
  };
  /** 置き場の BET と追加BET を、まとめて移す。 */
  const moveBets = (
    owner: ChipOwner,
    to: Place,
    startMs: number,
    endMs: number,
    addShownFrom = 0,
  ) => {
    const player = state.players.find((p) => p.id === owner);
    if (!player) return;
    const bet = Math.min(player.autoBet, player.bet);
    chip(betPlace(owner, "bet"), to, bet, "bet", startMs, endMs);
    chip(betPlace(owner, "add"), to, player.bet - bet, "add", startMs, endMs, addShownFrom);
  };

  if (event.type === "roundStart") {
    for (const { owner, amount } of event.bets)
      chip(
        { at: "player", ...seatFields(owner) },
        betPlace(owner, "bet"),
        amount,
        "bet",
        0,
        durationMs,
      );
  } else if (event.type === "settlement") {
    const each = event.results.length ? 1 / event.results.length : 1;
    event.results.forEach(({ owner, result, received }, i) => {
      effect(result, owner, i * each, (i + 1) * each);
      // BUST した席のチップは、BUST の時に回収している。
      if (state.players.find((p) => p.id === owner)?.status === "bust") return;
      const start = at(i * each);
      const middle = at((i + 0.5) * each);
      const end = at((i + 1) * each);
      const home: Place = { at: "player", ...seatFields(owner) };
      if (result === "lose") moveBets(owner, { at: "tray" }, start, end);
      else if (result === "push") moveBets(owner, home, middle, end);
      else {
        chip({ at: "tray" }, betPlace(owner, "payout"), received, "payout", start, middle);
        chip(betPlace(owner, "payout"), home, received, "payout", middle, end, middle);
        moveBets(owner, home, middle, end);
      }
    });
  } else if (event.type === "flipThreeStart") effect("flipThree", event.to);
  else if (event.type === "cashOut") effect("cashOut", event.owner);
  else if (event.type === "draw") planDraw(event);
  else if (event.type === "dealerReveal") {
    const { card, result, used } = event;
    const discarded = result === "secondChance";
    // めくるのは、公開の前に伏せてあった場所(公開する札を除いた数字の列の次)。
    const held = final.cards.filter(
      (c) => c.seat === "dealer" && c.zone === "number" && c.id !== card.id,
    ).length;
    const slot: Place = { at: "seat", seat: "dealer", zone: "number", index: held };
    const move = (from: Place, to: Place, start: number, end: number, fromFaceUp: boolean) =>
      moves.push({
        kind: "card",
        id: card.id,
        face: card.face,
        from,
        to,
        startMs: at(start),
        endMs: at(end),
        fromFaceUp,
        faceUp: true,
        scale: 1,
      });
    for (const turn of CARD_ALLOCATION.reveal())
      move(slot, slot, turn.start, turn.end, turn.fromFaceUp);
    // 加算と×2は、めくってから BONUS の枠へ移る。
    const kept = final.cards.find((c) => c.id === card.id);
    if (!discarded && kept && kept.zone !== "number")
      move(slot, slotOf(card.id, "dealer"), 0.65, 1, true);
    if (discarded) {
      discard(card, slot, 0.65, 1);
      if (used) discard(used, slotOf(used.id, "dealer", "second"), 0.65, 1);
      effect("secondChance", "dealer", 0.6, 1);
    }
    if (result === "bust") effect("bust", "dealer", 0.6, 1);
  }

  function discard(
    card: { id: string; face: GrandSevenFace | null },
    from: Place,
    start: number,
    end: number,
  ) {
    moves.push({
      kind: "card",
      id: card.id,
      face: card.face,
      from,
      to: { at: "discard" },
      startMs: at(start),
      endMs: at(end),
      fromFaceUp: true,
      faceUp: false,
      scale: 1,
    });
  }

  function planDraw(draw: Extract<GrandSevenEvent, { type: "draw" }>) {
    const { to, source, card, result, used, addBet } = draw;
    const face = card.face;
    const faceUp = face !== null;
    const special = face !== null && !face.startsWith("n");
    const kept = final.cards.some((c) => c.id === card.id);
    const slot: Place = kept ? slotOf(card.id, to) : { at: "discard" };
    const deck: Place = { at: to === "dealer" ? "dealerDeck" : "playerDeck" };
    const center: Place = { at: "center" };
    const move = (
      from: Place,
      target: Place,
      startMs: number,
      endMs: number,
      fromFaceUp: boolean,
      endFaceUp: boolean,
      scale: number,
    ) =>
      moves.push({
        kind: "card",
        id: card.id,
        face,
        from,
        to: target,
        startMs,
        endMs,
        fromFaceUp,
        faceUp: endFaceUp,
        scale,
      });
    // 配布の数字と裏の札は、席へ直接飛ばす。ほかは中央で大きく見せてから置く。
    const direct = face === null || (source === "deal" && !special && result === "kept");
    /** 札が置き場に着く割合。 */
    const landed = result === "bust" || result === "secondChance" ? 0.45 : 0.9;
    const points: Record<CardPoint, Place> = { source: deck, center, destination: slot };
    const steps = direct ? CARD_ALLOCATION.deal(faceUp) : CARD_ALLOCATION.draw(landed, kept);
    for (const part of steps)
      move(
        points[part.from],
        points[part.to],
        at(part.start),
        at(part.end),
        part.fromFaceUp,
        part.faceUp,
        part.enlarged ? 2 : 1,
      );

    // 自分の追加BETは、ドローの前から置いてある。ほかの席の分は、この出来事で置き場へ移る。
    const arriving = addBet && to !== "dealer" && to !== state.me ? addBet : 0;
    const addShownFrom = arriving ? at(0.2) : 0;
    if (arriving && to !== "dealer")
      chip({ at: "player", ...seatFields(to) }, betPlace(to, "add"), arriving, "add", 0, at(0.2));
    if (result === "secondChance" && used)
      discard(used, slotOf(used.id, to, "second"), landed, 0.8);

    const named =
      result === "secondChance"
        ? "secondChance"
        : face?.startsWith("plus")
          ? "bonus"
          : face === "times2"
            ? "double"
            : face === "freeze"
              ? "freeze"
              : null;
    if (named) {
      // ディーラーの FREEZE は、配布で引いた時だけ効く。凍った席にだけ出す。
      const seats: GrandSevenSeat[] =
        to !== "dealer" || named !== "freeze"
          ? [to]
          : source === "deal"
            ? state.players.filter((p) => p.frozen).map((p) => p.id)
            : [];
      for (const seat of seats) effect(named, seat, direct ? 0 : landed * 0.4, 1);
    }
    if (result === "grandSeven") effect("grandSeven", to, 0.45, 1);
    if (result === "bust") {
      effect("bust", to, landed, 1);
      if (to !== "dealer") moveBets(to, { at: "tray" }, at(0.75), durationMs, addShownFrom);
    }
  }

  const over = playback && playback.now >= step.startedAt + durationMs;
  return {
    durationMs,
    moves: over || playback?.reducedMotion ? [] : moves,
    effects: over ? [] : effects,
    final,
  };
}
