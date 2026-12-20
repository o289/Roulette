import {
  NOBLE_SECONDS,
  SPLENDER_ASSETS,
  type SplenderAction,
  type SplenderAsset,
  type SplenderCommand,
  type SplenderPhase,
  type SplenderPublicPlayer,
  type SplenderPublicState,
  type SplenderSeat,
  type SplenderSettings,
} from "../../../shared/splender-roulette.ts";
import { BET_CLOSE_MS, RESULT_REVEAL_MS } from "../../../shared/round-timing.ts";
import type { CardFace, CardLevel } from "../../../src/game/splender-roulette/card-artwork.ts";
import type { NobleFace } from "../../../src/game/splender-roulette/noble-artwork.ts";
import type { ChipOwner } from "../../../src/game/state/chip-model.ts";
import type { NpcPersonality } from "../../../shared/game-modes/npc.ts";
import { availableActions, applyAction, eligibleNobles, type Account } from "./actions.ts";
import { canAddBet, emptyBalance, evaluateBets, parseStake, type Bet } from "./betting.ts";
import { dealMarket, dealNobles, drawSplenderCard, shuffled } from "./market.ts";

export type Player = SplenderSeat &
  Account & {
    bets: Bet[];
    ready: boolean;
    points: number;
    totalBet: bigint;
    acted: boolean;
    rescueStreak: number;
    rescues: Array<{ round: number; coins: number }>;
    goal: string | null;
  };

export type Match = {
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
  order: ChipOwner[];
  cardSequence: number;
  betSequence: number;
  spinStartedAt: number | null;
  spinCheckpoint: { seed: number; pocket: number } | null;
};

type Auto = {
  bet: (
    match: Match,
    player: Player,
    random: () => number,
  ) => { asset: SplenderAsset; betId: string; amount: bigint } | null;
  action: (match: Match, player: Player, personality: NpcPersonality) => SplenderAction | undefined;
  noble: (match: Match, player: Player, candidates: NobleFace[]) => NobleFace;
};
const ACTION_DISPLAY_MS = 1250;
const PAYOUT_MS = 1100;
const NEXT_ROUND_MS = 950;
const NPC_THINK_MS = 850;

function phase(match: Match, value: SplenderPhase, now: number, delay: number | null) {
  match.phase = value;
  match.deadline = delay === null ? null : now + delay;
}

function draw(match: Match, level: CardLevel, random: () => number) {
  return drawSplenderCard(`${match.gameId}-card-${++match.cardSequence}`, level, random);
}

function nextRound(match: Match, now: number, random: () => number, auto: Auto) {
  match.round++;
  match.pocket = null;
  match.active = null;
  match.spinStartedAt = null;
  match.spinCheckpoint = null;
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
    if (guess) addBet(match, player, guess.betId, guess.asset, guess.amount);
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
    spinStartedAt: null,
    spinCheckpoint: null,
    players: seats.map((seat) => ({
      ...seat,
      balance: emptyBalance(BigInt(settings.initialCoins)),
      owned: [],
      reserved: [],
      bets: [],
      ready: false,
      acted: false,
      points: 0,
      totalBet: 0n,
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

function addBet(match: Match, player: Player, betId: string, asset: SplenderAsset, amount: bigint) {
  const candidate: Bet = {
    owner: player.id,
    betId,
    asset,
    amount,
    id: `${match.gameId}-bet-${match.betSequence + 1}`,
  };
  if (!canAddBet(player.bets, candidate, player.balance)) return false;
  match.betSequence++;
  player.bets.push(candidate);
  return true;
}

function closeBets(match: Match, now: number) {
  for (const player of match.players) player.ready = true;
  phase(match, "locked", now, BET_CLOSE_MS);
}

function compareAmount(a: bigint, b: bigint) {
  return a === b ? 0 : a > b ? -1 : 1;
}

function settle(match: Match, now: number, random: () => number) {
  const order = shuffled(match.players, random).map((player) => {
    const gain = evaluateBets(player.bets, match.pocket!);
    if (gain.asset) player.balance[gain.asset] += gain.payout - gain.amount;
    player.totalBet += gain.converted;
    return { player, gain };
  });
  order.sort(
    (a, b) =>
      a.gain.priority - b.gain.priority ||
      (a.gain.priority <= 2
        ? compareAmount(a.gain.payout, b.gain.payout) || compareAmount(a.gain.amount, b.gain.amount)
        : compareAmount(a.player.totalBet, b.player.totalBet)),
  );
  match.order = order.map(({ player }) => player.id);
  phase(match, "payout", now, PAYOUT_MS);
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
      player.balance.coin += BigInt(coins);
      player.rescues.push({ round: match.round, coins });
      player.rescueStreak = 0;
    }
  }
  match.active = null;
  phase(match, "betweenRounds", now, NEXT_ROUND_MS);
}

function chooseNext(match: Match, now: number) {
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
  phase(match, "choosing", now, next.npc ? NPC_THINK_MS : match.settings.actionSeconds * 1000);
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
  const result = applyAction(player, match.market, action, (level) => draw(match, level, random));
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
    if (command.type === "place") {
      const amount = parseStake(command.amount);
      if (amount === null || !addBet(match, player, command.betId, command.asset, amount))
        return false;
    } else if (command.type === "undo") {
      if (!player.bets.pop()) return false;
    } else if (command.type === "confirm") {
      player.ready = true;
      if (match.players.every(({ ready }) => ready)) closeBets(match, now);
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
      closeBets(match, now);
      break;
    case "locked":
      phase(match, "spinning", now, null);
      break;
    case "result":
      settle(match, now, random);
      break;
    case "payout":
      chooseNext(match, now);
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
    balance: Object.fromEntries(
      SPLENDER_ASSETS.map((asset) => [asset, player.balance[asset].toString()]),
    ) as SplenderPublicPlayer["balance"],
    owned: player.owned,
    reserved: player.reserved.map((item) =>
      item.hidden && !self ? { level: item.card.level, hidden: true } : item,
    ),
    discountStage: player.discountStage,
    points: player.points,
    totalBet: player.totalBet.toString(),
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
    settlements:
      match.pocket !== null && match.phase === "payout"
        ? match.players.flatMap(({ id, bets }) => {
            const result = evaluateBets(bets, match.pocket!);
            return result.asset
              ? [
                  {
                    owner: id,
                    asset: result.asset,
                    stake: result.amount.toString(),
                    payout: result.payout.toString(),
                  },
                ]
              : [];
          })
        : [],
    bets: match.players.flatMap(({ bets }) =>
      bets.map(({ amount, ...bet }) => ({ ...bet, amount: amount.toString() })),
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
