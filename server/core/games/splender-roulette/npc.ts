import { boardBets } from "../../../../shared/games/common/board/board-model.ts";
import { pocketOrder } from "../../../../shared/games/common/roulette.ts";
import {
  GEM_TAKE_COUNTS,
  SPLENDER_ASSETS,
  SPLENDER_GEMS,
  UPGRADE_COINS,
  type SplenderAction,
  type SplenderPublicPlayer,
} from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import type { NpcPersonality } from "../../../../shared/games/common/npc.ts";
import { AUTO_AMOUNT_UNIT, ceilToUnit } from "../../../../shared/games/common/state/chip-model.ts";
import type {
  CardFace,
  CardGemKind,
} from "../../../../shared/games/splender-roulette/card-face.ts";
import type { NobleFace } from "../../../../shared/games/splender-roulette/noble-face.ts";
import { availableActions, countCards, discountedCost } from "./actions.ts";
import { assetAmount, coinTotal, outsideBet, returnMultiplier } from "./betting.ts";
import { publicPlayer, type Match, type Player } from "./state.ts";

export const TENDENCIES = {
  cautious: { risk: 0.1, points: 1.9, gems: 3.0, growth: 4.2, upgrade: 0.8, block: 0.65 },
  balanced: { risk: 0.21, points: 3.0, gems: 2.6, growth: 3.0, upgrade: 1.7, block: 1.0 },
  aggressive: { risk: 0.35, points: 4.4, gems: 1.7, growth: 2.0, upgrade: 1.2, block: 1.2 },
  gambler: { risk: 0.52, points: 4.7, gems: 1.45, growth: 1.7, upgrade: 1.15, block: 1.0 },
  strategic: { risk: 0.25, points: 3.1, gems: 2.0, growth: 4.0, upgrade: 3.8, block: 2.1 },
} satisfies Record<NpcPersonality, Record<string, number>>;

function opponents(match: Match, player: Player) {
  return match.players
    .filter(({ id }) => id !== player.id)
    .map((opponent) => publicPlayer(opponent, false));
}

function shortfall(player: Player, card: CardFace): Record<CardGemKind, number> {
  const cost = discountedCost(player, card);
  return Object.fromEntries(
    SPLENDER_GEMS.map((kind) => [kind, Math.max(0, cost[kind] - player.balance[kind])]),
  ) as Record<CardGemKind, number>;
}

function goalCard(match: Match, player: Player, personality: NpcPersonality) {
  const rules = TENDENCIES[personality];
  const cards = [...match.market.flat(), ...player.reserved.map(({ card }) => card)];
  const rank = cards
    .map((card) => {
      const gap = Object.values(shortfall(player, card)).reduce((sum, amount) => sum + amount, 0);
      const prepaid = player.reserved.some((entry) => entry.card.id === card.id);
      const price = prepaid ? 0 : card.coinCost;
      const shortage = Math.max(0, price - coinTotal(player.balance));
      return {
        card,
        rank:
          card.points * rules.points +
          rules.growth +
          (card.id === player.goal ? 1.7 : 0) -
          Math.max(0, gap - player.balance.wild) * 0.07 -
          shortage * 0.002 -
          price * 0.0009,
      };
    })
    .sort((a, b) => b.rank - a.rank);
  const best = rank[0]?.card;
  if (player.npc) player.goal = best?.id ?? null;
  return best;
}

function visibleThreat(foe: SplenderPublicPlayer, target: number) {
  const remaining = target - foe.points;
  // A face-down card reveals its level and no other attributes.
  const reach = (level: number) =>
    level === 1
      ? remaining <= 1
        ? 0.3
        : 0
      : level === 2
        ? Math.max(0, Math.min(5, 6 - remaining)) / 5
        : remaining <= 6
          ? 1
          : remaining === 7
            ? 0.733
            : remaining === 8
              ? 0.467
              : remaining === 9
                ? 0.2
                : remaining === 10
                  ? 0.1
                  : 0;
  const reserved = foe.reserved.map((entry) =>
    "card" in entry ? Number(entry.card.points >= remaining) : reach(entry.level),
  );
  return Math.max(0, ...reserved);
}

function canOppBuy(foe: SplenderPublicPlayer, card: CardFace) {
  if (coinTotal(foe.balance) < card.coinCost) return false;
  const owned = countCards(foe.owned);
  const missing = SPLENDER_GEMS.reduce(
    (sum, kind) =>
      sum +
      Math.max(
        0,
        (card.gemCost[kind] ?? 0) - owned[kind] * (foe.discountStage + 1) - foe.balance[kind],
      ),
    0,
  );
  return missing <= foe.balance.wild;
}

const board = boardBets("jewelry");
const pockets = pocketOrder("jewelry").length;

function bet(match: Match, player: Player, random: () => number) {
  const personality = player.npc ?? "balanced";
  const style = TENDENCIES[personality];
  const goal = goalCard(match, player, personality);
  const shortage = goal ? shortfall(player, goal) : null;
  const visible = opponents(match, player);
  const urgency = Math.max(
    0,
    ...visible.map((foe) =>
      Math.max(foe.points / match.settings.target, visibleThreat(foe, match.settings.target)),
    ),
  );
  const rescueRounds = 3 + player.rescues.length - player.rescueStreak;
  const reserve = Math.min(UPGRADE_COINS[player.discountStage] ?? Infinity, goal?.coinCost ?? 250);
  const options = [];
  const positions = board.filter((option) =>
    personality === "gambler" || personality === "aggressive"
      ? option.type === "straight" || option.type === "line" || outsideBet(option)
      : outsideBet(option) || option.type === "street" || option.type === "corner",
  );
  const noBetScore = 1.08 + random() * (1.15 - style.risk) + Math.max(0, rescueRounds - 1) * 0.035;
  for (const asset of SPLENDER_ASSETS) {
    const balance = assetAmount(player.balance, asset);
    if (balance <= 0) continue;
    const protection =
      asset === "coin"
        ? balance > reserve
          ? reserve
          : Math.floor(balance / 2)
        : asset === "wild"
          ? Object.values(shortage ?? {}).reduce((sum, quantity) => sum + quantity, 0)
          : goal?.gemCost[asset]
            ? Math.max(0, (goal.gemCost[asset] ?? 0) - (shortage?.[asset] ?? 0))
            : 0;
    const expendable =
      balance > protection ? balance - protection : asset === "wild" ? 0 : Math.floor(balance / 4);
    if (expendable <= 0) continue;
    const rate = Math.max(1, Math.round(100 * style.risk * (1 + urgency * 0.25)));
    const portion = (expendable * rate) / 100;
    // コインは5の倍数にする(全額はそのまま)。宝石は個数のまま。
    const amount = Math.min(
      asset === "coin" ? ceilToUnit(portion, AUTO_AMOUNT_UNIT) : Math.ceil(portion),
      balance,
    );
    for (const option of positions) {
      if (asset === "wild" && outsideBet(option)) continue;
      const chance = option.numbers.length / pockets;
      const multiplier = returnMultiplier(option, asset);
      const initiative = chance * (asset === "coin" ? 0.43 : 0.85);
      const pressure = (urgency + 0.4) * style.risk * Math.log1p(multiplier);
      const needed =
        asset === "coin"
          ? Number(balance <= reserve) * 0.45
          : asset === "wild"
            ? 1.15
            : Math.min(0.85, (shortage?.[asset] ?? 0) / 100);
      const cost = Number(amount >= Math.floor(balance / 2)) * 0.15 + needed;
      const score = chance * multiplier + initiative + pressure + random() * 0.54 - cost;
      options.push({ score, asset, betId: option.id, amount });
    }
  }
  options.sort((a, b) => b.score - a.score);
  return options[0] && options[0].score > noBetScore ? options[0] : null;
}

function action(match: Match, player: Player, personality: NpcPersonality) {
  const rules = TENDENCIES[personality];
  const goal = goalCard(match, player, personality);
  const visible = opponents(match, player);
  const needed = goal ? shortfall(player, goal) : null;
  const publicCards = match.market.flat();
  const own = countCards(player.owned);
  const missingForNoble = (card: CardFace) =>
    Math.max(
      0,
      ...match.nobles.flatMap((tile) => {
        if (!tile?.requirements.some(({ kind }) => kind === card.discount)) return [];
        const remaining = tile.requirements.reduce(
          (sum, req) => sum + Math.max(0, req.cards - own[req.kind]),
          0,
        );
        return [remaining > 0 ? 4 / remaining : 0];
      }),
    );
  const score = (option: SplenderAction) => {
    if (option.type === "takingGems") {
      const quantity = GEM_TAKE_COUNTS[option.colors.length === 1 ? 1 : 3];
      return (
        rules.gems +
        option.colors.reduce(
          (sum, kind) =>
            sum + Math.min(quantity, needed?.[kind] ?? 0) * 0.18 + 3 / (3 + player.balance[kind]),
          0,
        )
      );
    }
    if (option.type === "upgrading") {
      return (
        rules.upgrade +
        Math.min(5, player.owned.length * 0.65) -
        Math.max(
          0,
          Number(visible.some((opponent) => visibleThreat(opponent, match.settings.target) > 0.5)) *
            0.75,
        )
      );
    }
    const card =
      "cardId" in option
        ? (publicCards.find(({ id }) => id === option.cardId) ??
          player.reserved.find(({ card }) => card.id === option.cardId)?.card)
        : null;
    if (!card && option.type === "reserving" && "deck" in option)
      return 0.4 + option.deck * 0.14 + rules.growth * 0.28;
    if (!card) return 0;
    const block =
      rules.block *
      Math.max(
        0,
        ...visible.map((foe) =>
          canOppBuy(foe, card)
            ? foe.points + card.points >= match.settings.target
              ? 5.8
              : 1.3
            : 0,
        ),
      );
    const bonus = card.id === goal?.id ? 1.35 : 0;
    if (option.type === "reserving") {
      const gap = Object.values(shortfall(player, card)).reduce((sum, amount) => sum + amount, 0);
      return 0.65 + rules.growth * 0.35 + bonus * 0.8 + block - Math.min(6, gap * 0.012);
    }
    if (player.points + card.points >= match.settings.target) return 1000 + card.points;
    return (
      rules.growth +
      card.points * rules.points +
      bonus +
      block +
      missingForNoble(card) * rules.growth
    );
  };
  return availableActions(player, match.market)
    .map((option) => ({ option, score: score(option) }))
    .sort((a, b) => b.score - a.score)[0]?.option;
}

function noble(match: Match, player: Player, candidates: NobleFace[]) {
  const visible = opponents(match, player);
  const weight = (tile: NobleFace) =>
    Math.max(
      0,
      ...visible.map((foe) => {
        const counts = countCards(foe.owned);
        const missing = tile.requirements.reduce(
          (sum, req) => sum + Math.max(0, req.cards - counts[req.kind]),
          0,
        );
        return (foe.points + tile.points >= match.settings.target ? 3 : 1) / (1 + missing);
      }),
    );
  return [...candidates].sort((a, b) => weight(b) - weight(a))[0];
}

export const splenderNpc = { bet, action, noble };
