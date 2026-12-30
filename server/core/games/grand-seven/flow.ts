import type { GrandSevenCard } from "../../../../shared/games/grand-seven/cards.ts";
import { grandSevenEffectMs } from "../../../../shared/games/grand-seven/effect-timing.ts";
import type {
  GrandSevenEvent,
  GrandSevenSeat,
} from "../../../../shared/games/grand-seven/events.ts";
import {
  DEALER_ALWAYS_DRAW_NUMBERS,
  DEALER_MIN_NUMBERS,
  DEALER_STAND_TOTAL,
  FLIP_THREE_BET_SECONDS,
  FLIP_THREE_DRAWS,
  MIN_BET,
} from "../../../../shared/games/grand-seven/rules.ts";
import { applyCard } from "./cards-effect.ts";
import { startRound, type Match, type MatchPlayer } from "./match.ts";
import { decideGrandSeven } from "./npc.ts";
import { allowedActions, canAddBet, pendingBet } from "./permissions.ts";
import { dealerTotal, multiplierOf, payoutOf } from "./scoring.ts";
import { rankPlayers, settleRound } from "./settlement.ts";
import { matchView } from "./view.ts";

// export が4つあるのは、どれも「試合を1つ進める」の役割だから。
// 操作、時間切れ、ラウンドの開始、次に起こす時刻は、同じ区切り(stage)の扱いを共有する。

/** NPC が、演出の後に選ぶまでの時間。 */
const NPC_THINK_MS = 800;

const playerOf = (match: Match, id: GrandSevenSeat | null) =>
  match.players.find((player) => player.id === id)!;

function draw(match: Match, deck: "player" | "dealer"): GrandSevenCard {
  return { id: `${match.round}-${++match.cards}`, face: match.decks[deck].shift()! };
}

/** ディーラーがもう1枚引くか(要件77)。 */
function dealerDraws(match: Match) {
  const { dealer } = match;
  if (dealer.status !== "drawing") return false;
  // 全員がバーストか GRAND SEVEN なら、清算が変わらないので引かない。
  if (!match.players.some(({ status }) => status === "cashedOut")) return false;
  return (
    dealer.numbers.length < DEALER_MIN_NUMBERS ||
    dealer.numbers.length === DEALER_ALWAYS_DRAW_NUMBERS ||
    dealerTotal(dealer) < DEALER_STAND_TOTAL
  );
}

const dealtToDealer = ({ dealer }: Match) =>
  dealer.numbers.length + dealer.bonuses.length + (dealer.double ? 1 : 0) + (dealer.hole ? 1 : 0);

/** 次にすること。区切り(stage)の移り変わりも、ここで決める。 */
function upcoming(match: Match) {
  const { flip, dealer } = match;
  if (match.stage === "over") return { kind: "none" } as const;
  if (flip) {
    const hand = flip.seat === "dealer" ? dealer : playerOf(match, flip.seat);
    const playing = hand.status === "playing" || hand.status === "drawing";
    return { kind: playing && flip.left > 0 ? "forced" : "flipEnd" } as const;
  }
  if (match.stage === "settled")
    return { kind: match.round >= match.settings.rounds ? "finish" : "nextRound" } as const;
  const inOrder = match.order.map((id) => playerOf(match, id));
  if (match.stage === "deal") {
    // 全員に1枚ずつ配ってから、FLIP THREE を処理する(要件42)。
    const waiting = inOrder[match.dealt];
    if (waiting) return { kind: "deal", player: waiting } as const;
  }
  const flipping = inOrder.find((player) => player.pendingFlipThree > 0);
  if (flipping) return { kind: "flipStart", seat: flipping.id as GrandSevenSeat } as const;
  if (dealer.pendingFlipThree > 0)
    return { kind: "flipStart", seat: "dealer" as GrandSevenSeat } as const;
  if (match.stage === "deal") {
    if (dealtToDealer(match) < 2) return { kind: "dealerDeal" } as const;
    match.stage = "turns";
  }
  if (match.stage === "turns") {
    const next = inOrder.find(({ status }) => status === "playing");
    if (next) return { kind: "turn", player: next } as const;
    match.stage = "dealer";
    dealer.status = "drawing";
  }
  if (dealer.hole) return { kind: "reveal" } as const;
  return { kind: dealerDraws(match) ? "dealerDraw" : "settle" } as const;
}

/** 出来事を記録して、次に誰が何を待つかを決める。 */
function emit(match: Match, now: number, event: GrandSevenEvent) {
  match.step = { seq: (match.step?.seq ?? 0) + 1, startedAt: now, event };
  match.readyAt = now + grandSevenEffectMs(event);
  match.deadline = null;
  const next = upcoming(match);
  const choose = (phase: "turn" | "flipThreeBet", seat: GrandSevenSeat, seconds: number) => {
    match.phase = phase;
    match.active = seat;
    match.decision++;
    match.deadline = match.readyAt + seconds * 1_000;
  };
  if (next.kind === "turn") return choose("turn", next.player.id, match.settings.turnSeconds);
  // 番の途中で引いた FLIP THREE は、始める前の間も、その席の強制ドロー中として見せる。
  const seat =
    match.flip?.seat ??
    (next.kind === "flipStart" && match.stage !== "deal" ? next.seat : undefined);
  // 配布中の FLIP THREE には、追加BETの受付を開かない(要件42)。
  if (
    event.type === "flipThreeStart" &&
    match.stage !== "deal" &&
    seat &&
    seat !== "dealer" &&
    canAddBet(playerOf(match, seat))
  )
    return choose("flipThreeBet", seat, FLIP_THREE_BET_SECONDS);
  if (match.stage === "over") match.phase = "finished";
  else if (match.stage === "settled") match.phase = "settlement";
  else if (seat) match.phase = "drawing";
  else match.phase = match.stage === "dealer" ? "dealer" : "dealing";
  match.active = seat ?? (match.stage === "dealer" ? "dealer" : null);
}

/** 1枚引いて反映する。人の追加BETは、ここで確定する(要件15)。 */
function drawCard(
  match: Match,
  now: number,
  seat: MatchPlayer | "dealer",
  source: "deal" | "turn" | "flipThree" | "dealer",
) {
  const card = draw(match, seat === "dealer" ? "dealer" : "player");
  let addBet = 0;
  if (seat !== "dealer") {
    addBet = pendingBet(seat);
    seat.pendingChips = [];
    seat.balance -= addBet;
    seat.bet += addBet;
    seat.totalBet += addBet;
    match.seen.push(card.face);
  }
  const { result, used } = applyCard(match, seat, card);
  emit(match, now, {
    type: "draw",
    to: seat === "dealer" ? "dealer" : seat.id,
    source,
    card,
    result,
    ...(used && { used }),
    ...(addBet && { addBet }),
  });
}

/** 番の人、または受付中の人が引く。 */
function drawChosen(match: Match, now: number) {
  const player = playerOf(match, match.active);
  if (match.flip) {
    match.flip.left--;
    drawCard(match, now, player, "flipThree");
  } else drawCard(match, now, player, "turn");
}

function cashOut(match: Match, now: number) {
  const player = playerOf(match, match.active);
  player.status = "cashedOut";
  const multiplier = multiplierOf(player);
  emit(match, now, {
    type: "cashOut",
    owner: player.id,
    multiplier,
    payout: payoutOf(player),
  });
}

/** 選べる人の操作。選べない操作なら false。 */
export function act(match: Match, type: "draw" | "cashOut", now: number) {
  const allowed = allowedActions(match, playerOf(match, match.active));
  if (type === "draw") {
    if (!allowed.canDraw) return false;
    drawChosen(match, now);
  } else {
    if (!allowed.canCashOut) return false;
    cashOut(match, now);
  }
  return true;
}

/** 自動の進行。NPC の選択と、人の時間切れも、ここで処理する。 */
export function advance(match: Match, now: number, random: () => number) {
  if (match.phase === "turn" || match.phase === "flipThreeBet") {
    const player = playerOf(match, match.active);
    player.pendingChips = [];
    if (player.npc) {
      const view = matchView(match, player.id, player.id, now, () => true);
      const choice = decideGrandSeven(view, [...match.seen]);
      if (choice.type === "cashOut" && act(match, "cashOut", now)) return;
      if (canAddBet(player) && choice.addBet >= MIN_BET && choice.addBet <= player.balance)
        player.pendingChips = [choice.addBet];
      drawChosen(match, now);
    } else if (!act(match, "cashOut", now)) drawChosen(match, now);
    // 時間切れは、確定できれば確定し、できなければ1枚引く(要件46)。
    return;
  }
  const next = upcoming(match);
  switch (next.kind) {
    case "deal":
      match.dealt++;
      return drawCard(match, now, next.player, "deal");
    case "forced":
      match.flip!.left--;
      return drawCard(
        match,
        now,
        match.flip!.seat === "dealer" ? "dealer" : playerOf(match, match.flip!.seat),
        "flipThree",
      );
    case "flipStart": {
      const hand = next.seat === "dealer" ? match.dealer : playerOf(match, next.seat);
      hand.pendingFlipThree--;
      match.flip = { seat: next.seat, left: FLIP_THREE_DRAWS };
      return emit(match, now, { type: "flipThreeStart", to: next.seat });
    }
    case "flipEnd": {
      const { seat, left } = match.flip!;
      match.flip = null;
      return emit(match, now, { type: "flipThreeEnd", to: seat, aborted: left > 0 });
    }
    case "dealerDeal": {
      // 2枚目の数字・加算・×2 は裏。中身は、公開まで出来事にも入れない。
      const first = dealtToDealer(match) === 0;
      const face = match.decks.dealer[0]!;
      if (first || face === "second" || face === "freeze" || face === "three")
        return drawCard(match, now, "dealer", "deal");
      match.dealer.hole = draw(match, "dealer");
      return emit(match, now, {
        type: "draw",
        to: "dealer",
        source: "deal",
        card: { id: match.dealer.hole.id, face: null },
        result: "kept",
      });
    }
    case "reveal": {
      const card = match.dealer.hole!;
      match.dealer.hole = null;
      const { result, used } = applyCard(match, "dealer", card);
      return emit(match, now, {
        type: "dealerReveal",
        card,
        result: result === "bust" || result === "secondChance" ? result : "kept",
        ...(used && { used }),
      });
    }
    case "dealerDraw":
      return drawCard(match, now, "dealer", "dealer");
    case "settle":
      if (match.dealer.status === "drawing") match.dealer.status = "stood";
      match.stage = "settled";
      return emit(match, now, { type: "settlement", results: settleRound(match) });
    case "finish": {
      match.stage = "over";
      match.finishedAt = now;
      const ranks = rankPlayers(match.players);
      const winners = match.order.filter((id) => ranks.get(id) === 1);
      return emit(match, now, { type: "finished", winners });
    }
    case "nextRound":
      return openRound(match, now, random);
  }
}

/** 次のラウンドを始める。 */
export function openRound(match: Match, now: number, random: () => number) {
  const bets = startRound(match, random);
  emit(match, now, { type: "roundStart", round: match.round, bets });
}

/** 次に部屋を起こす時刻。null は起こさない。 */
export function nextWake(match: Match) {
  if (match.phase === "finished") return null;
  if (match.deadline === null) return match.readyAt;
  return playerOf(match, match.active).npc ? match.readyAt + NPC_THINK_MS : match.deadline;
}
