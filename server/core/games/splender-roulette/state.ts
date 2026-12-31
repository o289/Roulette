import {
  addToPurse,
  payFromPurse,
  purseFromTotal,
  purseFromValues,
} from "../../../../shared/games/common/chip-purse.ts";
import { freeActionLimit } from "../../../../shared/games/splender-roulette/free-action.ts";
import {
  NOBLE_SECONDS,
  PHASE_ANNOUNCE_MS,
  type SplenderAction,
  type SplenderAsset,
  type SplenderBetPayload,
  type SplenderCommand,
  type SplenderGemAsset,
  type SplenderPhase,
  type SplenderPublicPlayer,
  type SplenderPublicState,
  type SplenderSeat,
  type SplenderSettings,
} from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import {
  BET_CLOSE_MS,
  RESULT_REVEAL_MS,
  MAX_SETTLEMENT_WAIT_MS,
} from "../../../../shared/round-timing.ts";
import type { CardFace, CardLevel } from "../../../../shared/games/splender-roulette/card-face.ts";
import type { NobleFace } from "../../../../shared/games/splender-roulette/noble-face.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { NpcPersonality } from "../../../../shared/games/common/npc.ts";
import { availableActions, applyAction, eligibleNobles, type Account } from "./actions.ts";
import { emptyBalance, evaluateBets, splenderBook, stakeFromPayload, type Bet } from "./betting.ts";
import type { BetCommand } from "../../../../shared/games/common/bet-command.ts";
import { runBetCommand } from "../../betting/bet-flow.ts";
import { quoteExchange } from "../../../../shared/games/common/state/chip-exchange.ts";
import { makeDenominations } from "../../../../shared/games/common/state/roulette-settlement.ts";
import { dealMarket, dealNobles, drawSplenderCard, shuffled } from "./market.ts";

export type Player = SplenderSeat &
  Account & {
    bets: Bet[];
    ready: boolean;
    points: number;
    totalBet: number;
    acted: boolean;
    rescueStreak: number;
    rescues: Array<{ round: number; coins: number }>;
    goal: string | null;
  };

export type Match = {
  /** 配当の演出を見終わった人。以前の保存データには、ない。 */
  settled?: ChipOwner[];
  gameId: string;
  revision: number;
  round: number;
  phase: SplenderPhase;
  deadline: number | null;
  pocket: number | null;
  active: ChipOwner | null;
  settings: SplenderSettings;
  players: Player[];
  market: CardFace[][];
  nobles: Array<NobleFace | null>;
  ranks: SplenderPublicState["ranks"];
  /** 試合が終わった(`finished` になった)時刻。保存済みの古い試合にはない。 */
  finishedAt?: number;
  order: ChipOwner[];
  cardSequence: number;
  betSequence: number;
};

type Auto = {
  bet: (
    match: Match,
    player: Player,
    random: () => number,
  ) => { asset: SplenderAsset; betId: string; amount: number } | null;
  action: (match: Match, player: Player, personality: NpcPersonality) => SplenderAction | undefined;
  noble: (match: Match, player: Player, candidates: NobleFace[]) => NobleFace;
};
const ACTION_DISPLAY_MS = 1250;
const NEXT_ROUND_MS = 950;
const NPC_THINK_MS = 850;

function phase(match: Match, value: SplenderPhase, now: number, delay: number | null) {
  match.phase = value;
  match.deadline = delay === null ? null : now + delay;
  if (value === "finished") match.finishedAt = now;
}

function draw(match: Match, level: CardLevel, random: () => number) {
  return drawSplenderCard(`${match.gameId}-card-${++match.cardSequence}`, level, random);
}

function nextRound(match: Match, now: number, random: () => number, auto: Auto) {
  match.round++;
  match.pocket = null;
  match.active = null;
  match.order = [];
  phase(match, "betting", now, match.settings.betSeconds * 1000);
  for (const player of match.players) {
    player.ready = false;
    player.acted = false;
    player.bets = [];
  }
  for (const player of match.players) {
    if (!player.npc) continue;
    const guess = auto.bet(match, player, random);
    if (guess) addNpcBet(match, player, guess);
    player.ready = true;
  }
}

export function createMatch(
  gameId: string,
  settings: SplenderSettings,
  seats: readonly SplenderSeat[],
  now: number,
  random: () => number,
  auto: Auto,
): Match {
  const match: Match = {
    gameId,
    settings: structuredClone(settings),
    revision: 0,
    round: 0,
    phase: "waiting",
    deadline: null,
    pocket: null,
    active: null,
    ranks: null,
    market: [],
    nobles: dealNobles(gameId, seats.length, random),
    order: [],
    cardSequence: 0,
    betSequence: 0,
    players: seats.map((seat) => ({
      ...seat,
      balance: emptyBalance(settings.initialCoins),
      owned: [],
      reserved: [],
      bets: [],
      ready: false,
      acted: false,
      points: 0,
      totalBet: 0,
      discountStage: 0,
      rescueStreak: 0,
      rescues: [],
      goal: null,
    })),
  };
  match.market = dealMarket((level) => draw(match, level, random));
  nextRound(match, now, random, auto);
  return match;
}

/** BETの流れ(置く、取り消す、確定)は、ROULETTE と共通(`server/core/betting/bet-flow.ts`)。ここは、SPLENDER の台帳との接続。 */
function betBook(match: Match) {
  return splenderBook(() => `${match.gameId}-bet-${match.betSequence + 1}`);
}

/** BETの命令を共通の流れで処理して、台帳(`bets` と `balance`)へ反映する。受け付けられなければ `null`。 */
function runBet(match: Match, player: Player, command: BetCommand<SplenderGemAsset>) {
  const result = runBetCommand(
    betBook(match),
    { bets: player.bets, balance: player.balance },
    player.id,
    command,
    "jewelry",
  );
  if (!result) return null;
  // ROULETTE と同じく、BETを置いた時点で保有から引く(台帳のアダプターが、引いた後の保有を返す)。
  if (command.type === "place") match.betSequence++;
  player.bets = result.state.bets;
  player.balance = result.state.balance;
  return result;
}

const addBet = (match: Match, player: Player, betId: string, stake: SplenderBetPayload) =>
  runBet(match, player, { type: "place", betId, stake }) !== null;

/** NPC は金額を決める。コインは手持ちの額面から払い(おつり付き)、置くチップは大きい額面から順にそろえる。 */
function addNpcBet(
  match: Match,
  player: Player,
  guess: { asset: SplenderAsset; betId: string; amount: number },
) {
  if (guess.asset !== "coin")
    return addBet(match, player, guess.betId, { asset: guess.asset, count: guess.amount });
  const paid = payFromPurse(player.balance.coin, guess.amount);
  if (!paid) return false;
  const values = makeDenominations(guess.amount);
  const before = player.balance;
  player.balance = { ...before, coin: addToPurse(paid.purse, purseFromValues(values)) };
  if (addBet(match, player, guess.betId, { asset: "coin", values })) return true;
  player.balance = before;
  return false;
}

/**
 * BETを締め切る。誰も賭けていないラウンドは、回転と配当を飛ばして、SPLENDERの手番へ進む。
 * 画面は配当を経ずに手番になるので、配当の後と同じく、案内の時間だけ締切を延ばす。
 */
function closeBets(match: Match, now: number, random: () => number) {
  for (const player of match.players) player.ready = true;
  if (match.players.some(({ bets }) => bets.length)) {
    phase(match, "locked", now, BET_CLOSE_MS);
    return;
  }
  setTurnOrder(
    match,
    match.players.map((player) => ({ player, gain: evaluateBets([], 0) })),
    random,
  );
  chooseNext(match, now, PHASE_ANNOUNCE_MS);
}

function compareAmount(a: number, b: number) {
  return a === b ? 0 : a > b ? -1 : 1;
}

function settle(match: Match, now: number, random: () => number) {
  const results = match.players.map((player) => {
    const gain = evaluateBets(player.bets, match.pocket!);
    // 賭けた分はBETを置いたときに引かれている。当たった分(賭け金を含む)を保有へ戻す。
    if (gain.asset === "coin")
      player.balance = { ...player.balance, coin: addToPurse(player.balance.coin, gain.coins) };
    else if (gain.asset) player.balance[gain.asset] += gain.payout;
    player.totalBet += gain.converted;
    return { player, gain };
  });
  setTurnOrder(match, results, random);
  match.settled = [];
  phase(match, "payout", now, MAX_SETTLEMENT_WAIT_MS);
}

/** 手番の順を決める。結果の種類、当たった量、累計BETの順で、同じなら抽選。 */
function setTurnOrder(
  match: Match,
  results: { player: Player; gain: ReturnType<typeof evaluateBets> }[],
  random: () => number,
) {
  const order = shuffled(results, random).sort(
    (a, b) =>
      a.gain.priority - b.gain.priority ||
      (a.gain.priority <= 2
        ? compareAmount(a.gain.payout, b.gain.payout) || compareAmount(a.gain.amount, b.gain.amount)
        : compareAmount(a.player.totalBet, b.player.totalBet)),
  );
  match.order = order.map(({ player }) => player.id);
}

/** 配当の演出を、接続中の人が全員見終わっていれば、次の手番へ進む。 */
export function finishPayout(match: Match, now: number) {
  if (match.phase !== "payout") return false;
  const watching = match.players.filter((player) => !player.npc && player.connected);
  if (!watching.length || watching.some(({ id }) => !match.settled?.includes(id))) return false;
  chooseNext(match, now, PHASE_ANNOUNCE_MS);
  match.revision++;
  return true;
}

/** 配当の演出を見終わった人(または、途中で入り直して、待たなくてよい人)を記録する。 */
export function markSettled(match: Match, id: ChipOwner) {
  if (match.phase !== "payout" || match.settled?.includes(id)) return false;
  match.settled = [...(match.settled ?? []), id];
  return true;
}

function endRound(match: Match, now: number) {
  for (const player of match.players) {
    // Gems can always be bought for 250 coins, so a player unable to act has a coin constraint.
    if (player.acted || availableActions(player, match.market).length) {
      player.rescueStreak = 0;
      continue;
    }
    player.rescueStreak++;
    if (player.rescueStreak >= 3 + player.rescues.length) {
      const coins = match.settings.initialCoins / 2;
      player.balance.coin = addToPurse(player.balance.coin, purseFromTotal(coins));
      player.rescues.push({ round: match.round, coins });
      player.rescueStreak = 0;
    }
  }
  match.active = null;
  phase(match, "betweenRounds", now, NEXT_ROUND_MS);
}

/** `extra` は、この手番の締切を延ばす時間(フェーズ切り替えの案内の分)。 */
function chooseNext(match: Match, now: number, extra = 0) {
  const eligible = new Set<ChipOwner>();
  for (const player of match.players) {
    if (player.acted || !availableActions(player, match.market).length) continue;
    player.rescueStreak = 0;
    eligible.add(player.id);
  }
  const nextId = match.order.find((id) => eligible.has(id));
  const next = match.players.find(({ id }) => id === nextId);
  if (!next) {
    endRound(match, now);
    return;
  }
  match.active = next.id;
  const wait = next.npc ? NPC_THINK_MS : match.settings.actionSeconds * 1000;
  phase(match, "choosing", now, wait + extra);
}

function finishTurn(match: Match, player: Player, now: number) {
  if (player.points >= match.settings.target) {
    const losers = match.players
      .filter(({ id }) => id !== player.id)
      .sort((a, b) => b.points - a.points || compareAmount(a.totalBet, b.totalBet));
    let rank = 2;
    match.ranks = [
      { id: player.id, rank: 1 },
      ...losers.map((loser, i) => {
        if (
          i > 0 &&
          (loser.points !== losers[i - 1].points || loser.totalBet !== losers[i - 1].totalBet)
        )
          rank = i + 2;
        return { id: loser.id, rank };
      }),
    ];
    match.active = null;
    phase(match, "finished", now, null);
    return;
  }
  chooseNext(match, now);
}

function takeNoble(match: Match, player: Player, tile: NobleFace, now: number) {
  const slot = match.nobles.findIndex((candidate) => candidate?.id === tile.id);
  match.nobles[slot] = null;
  player.points += tile.points;
  phase(match, "takingNoble", now, ACTION_DISPLAY_MS);
}

function afterAction(match: Match, player: Player, now: number) {
  const candidates = eligibleNobles(player, match.nobles);
  if (candidates.length === 1) takeNoble(match, player, candidates[0], now);
  else if (candidates.length > 1)
    phase(match, "choosingNoble", now, player.npc ? NPC_THINK_MS : NOBLE_SECONDS * 1000);
  else finishTurn(match, player, now);
}

function act(
  match: Match,
  player: Player,
  action: SplenderAction,
  now: number,
  random: () => number,
) {
  const result = applyAction(
    player,
    match.market,
    action,
    (level) => draw(match, level, random),
    // BETと出目は、次のラウンドが始まるまで残るので、タダはこのラウンドの手番だけになる。
    freeActionLimit(player.bets, match.pocket),
  );
  if (!result) return false;
  player.acted = true;
  player.rescueStreak = 0;
  player.points += result.points;
  phase(match, action.type, now, ACTION_DISPLAY_MS);
  return true;
}

export function invalidateMatch(match: Match, now: number) {
  if (match.phase === "finished" || match.phase === "invalid") return false;
  match.active = null;
  phase(match, "invalid", now, null);
  match.revision++;
  return true;
}

export function commandMatch(
  match: Match,
  id: ChipOwner,
  command: SplenderCommand,
  now: number,
  random: () => number,
) {
  const player = match.players.find((record) => record.id === id);
  if (!player || player.npc || match.deadline === null || now >= match.deadline) return false;
  if (match.phase === "betting" && !player.ready) {
    if (command.type === "place" || command.type === "undo" || command.type === "confirmBet") {
      const stake = command.type === "place" ? stakeFromPayload(command.bet) : null;
      if (command.type === "place" && (!stake || typeof command.betId !== "string")) return false;
      const result = runBet(
        match,
        player,
        command.type === "place"
          ? { type: "place", betId: command.betId, stake: stake! }
          : { type: command.type },
      );
      if (!result) return false;
      if (result.confirmed) {
        player.ready = true;
        if (match.players.every(({ ready }) => ready)) closeBets(match, now, random);
      }
    } else if (command.type === "exchange") {
      // 両替は、まだ置いていない保有のコインでだけできる(ROULETTE と同じ計算)。
      const quote = quoteExchange(player.balance.coin, command.from, command.to, command.count);
      if (!quote) return false;
      player.balance = { ...player.balance, coin: quote.held };
    } else return false;
  } else if (match.active === id && match.phase === "choosing" && command.type === "action") {
    if (!act(match, player, command.action, now, random)) return false;
  } else if (match.active === id && match.phase === "choosingNoble" && command.type === "noble") {
    const tile = eligibleNobles(player, match.nobles).find(
      ({ id: candidate }) => candidate === command.nobleId,
    );
    if (!tile) return false;
    takeNoble(match, player, tile, now);
  } else return false;
  match.revision++;
  return true;
}

export function expireMatch(match: Match, now: number, random: () => number, auto: Auto) {
  if (match.deadline === null || now < match.deadline) return false;
  const active = match.players.find(({ id }) => id === match.active);
  switch (match.phase) {
    case "betting":
      closeBets(match, now, random);
      break;
    case "locked":
      phase(match, "spinning", now, null);
      break;
    case "result":
      settle(match, now, random);
      break;
    case "payout":
      chooseNext(match, now, PHASE_ANNOUNCE_MS);
      break;
    case "choosing": {
      const action = active && auto.action(match, active, active.npc ?? "balanced");
      if (active && action && act(match, active, action, now, random)) break;
      const fallback = active && availableActions(active, match.market)[0];
      if (active && fallback && act(match, active, fallback, now, random)) break;
      chooseNext(match, now);
      break;
    }
    case "takingGems":
    case "buying":
    case "reserving":
    case "upgrading":
      afterAction(match, active!, now);
      break;
    case "choosingNoble":
      takeNoble(
        match,
        active!,
        auto.noble(match, active!, eligibleNobles(active!, match.nobles)),
        now,
      );
      break;
    case "takingNoble":
      finishTurn(match, active!, now);
      break;
    case "betweenRounds":
      nextRound(match, now, random, auto);
      break;
    default:
      return false;
  }
  match.revision++;
  return true;
}

/**
 * 回転をやり直す(物理演算の失敗、回転中の部屋の再起動)。BETは残して、`locked` へ戻す。
 * ROULETTE の `failSpin`(`retry`)と同じく、BETを残してやり直す。SPLENDER は、ホストの操作を待たず、
 * `BET_CLOSE_MS` 後に、自動で回転へ進む。
 */
export function restartSpin(match: Match, now: number) {
  if (match.phase !== "spinning") return false;
  phase(match, "locked", now, BET_CLOSE_MS);
  match.revision++;
  return true;
}

export function finishSpin(match: Match, pocket: number, now: number) {
  if (match.phase !== "spinning") return false;
  match.pocket = pocket;
  phase(match, "result", now, RESULT_REVEAL_MS);
  match.revision++;
  return true;
}

export function publicPlayer(player: Player, self: boolean): SplenderPublicPlayer {
  return {
    id: player.id,
    name: player.name,
    connected: player.connected,
    npc: player.npc,
    balance: { ...player.balance, coin: { ...player.balance.coin } },
    owned: player.owned,
    reserved: player.reserved.map((item) =>
      item.hidden && !self ? { level: item.card.level, hidden: true } : item,
    ),
    discountStage: player.discountStage,
    points: player.points,
    totalBet: player.totalBet,
    ready: player.ready,
  };
}

export function matchView(
  match: Match,
  me: ChipOwner,
  host: ChipOwner | null,
  now: number,
): SplenderPublicState {
  const mine = match.players.find(({ id }) => id === me);
  return {
    gameId: match.gameId,
    revision: match.revision,
    round: match.round,
    phase: match.phase,
    deadline: match.deadline,
    serverTime: now,
    pocket: match.pocket,
    host,
    me,
    settings: match.settings,
    active: match.active,
    players: match.players.map((owner) => publicPlayer(owner, owner.id === me)),
    market: match.market,
    nobles: match.nobles,
    ranks: match.ranks,
    finishedAt: match.finishedAt,
    settlements:
      match.pocket !== null && match.phase === "payout"
        ? match.players.flatMap(({ id, bets }) => {
            const result = evaluateBets(bets, match.pocket!);
            return result.asset
              ? [
                  {
                    owner: id,
                    asset: result.asset,
                    stake: result.amount,
                    payout: result.payout,
                  },
                ]
              : [];
          })
        : [],
    bets: match.players.flatMap(({ bets }) =>
      bets.map(({ values, ...bet }) => (values ? { ...bet, values: [...values] } : bet)),
    ),
    mine: {
      rescueStreak: mine?.rescueStreak ?? 0,
      rescues: mine?.rescues ?? [],
      nobleChoices:
        mine && match.active === me && match.phase === "choosingNoble"
          ? eligibleNobles(mine, match.nobles).map(({ id }) => id)
          : [],
    },
  };
}
