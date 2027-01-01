import type { DeathmatchSettings } from "../../../../../../shared/games/roulette/modes/deathmatch.ts";
import {
  requiredStake,
  type DeathmatchState,
} from "../../../../../../shared/games/roulette/public-room-state.ts";
import {
  DEFAULT_ROULETTE_VARIANT,
  type RouletteVariant,
} from "../../../../../../shared/games/common/roulette.ts";
import { compatibleAutoBetTargets } from "../../../../../../shared/games/common/roulette-rules.ts";
import { boardBets } from "../../../../../../shared/games/common/board/board-model.ts";
import {
  AUTO_AMOUNT_UNIT,
  CHIP_AMOUNT_UNIT,
  CHIP_DENOMINATIONS,
  type ChipDenomination,
  type ChipOwner,
} from "../../../../../../shared/games/common/state/chip-model.ts";
import {
  chipValue,
  exchangeStep,
} from "../../../../../../shared/games/common/state/chip-exchange.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
  updatePlayerRound,
  type ChipCounts,
} from "../../../../../../shared/games/common/state/player-chip-wallet.ts";
import { applyBetCommand, type BetLedger } from "../../bets.ts";

const descending = [...CHIP_DENOMINATIONS].reverse();

export function initialChips(funds: number): ChipCounts {
  const thousands = Math.floor((funds * 40) / 100_000);
  const hundreds = Math.floor((funds * 50) / 10_000);
  const remainder = funds - thousands * 1000 - hundreds * 100;
  // 残りの約7割を25、その残りの4分の3を10、あまりを5にする。
  const quarters = Math.floor((remainder * 7) / 250);
  const rest = remainder - quarters * 25;
  const tens = Math.floor((rest * 3) / 40);
  return {
    2.5: 0,
    5: (rest - tens * 10) / 5,
    10: tens,
    25: quarters,
    100: hundreds,
    500: 0,
    1000: thousands,
  };
}

export function minimumBet(settings: DeathmatchSettings, round: number): number {
  const { initialMinimumBet, minimumBetIncrease, increaseInterval } = settings;
  return (
    initialMinimumBet +
    minimumBetIncrease * increaseInterval * Math.floor((round - 1) / increaseInterval)
  );
}

export function roundStake(ledger: BetLedger, owner: ChipOwner): number {
  return ledger.bets.reduce((total, chip) => total + (chip.owner === owner ? chip.amount : 0), 0);
}

export function participants(match: DeathmatchState) {
  return Object.entries(match.players) as [
    ChipOwner,
    NonNullable<DeathmatchState["players"][ChipOwner]>,
  ][];
}

export function startMatch(
  settings: DeathmatchSettings,
  owners: readonly ChipOwner[],
  now: number,
) {
  return createMatch(
    settings.initialFunds,
    minimumBet(settings, 1),
    minimumBet(settings, 2),
    owners,
    now + settings.betDurationSeconds * 1000,
  );
}

export function createMatch(
  initialFunds: number,
  minimumBet: number,
  nextMinimumBet: number,
  owners: readonly ChipOwner[],
  endsAt: number,
) {
  const held = initialChips(initialFunds);
  const ledger = createPlayerRound((owner) => (owners.includes(owner) ? held : EMPTY_CHIP_COUNTS));
  const match: DeathmatchState = {
    roundNumber: 1,
    minimumBet,
    nextMinimumBet,
    endsAt,
    players: Object.fromEntries(
      owners.map((owner) => [
        owner,
        {
          confirmed: false,
          eliminated: false,
          assets: initialFunds,
          totalBet: 0,
          stake: 0,
          autoBet: 0,
        },
      ]),
    ),
    result: null,
  };
  return { ledger, match };
}

export function exchangeChips(
  ledger: BetLedger,
  owner: ChipOwner,
  from: ChipDenomination,
  to: ChipDenomination,
  count = exchangeStep(from, to),
) {
  return updatePlayerRound(ledger, { type: "exchange", owner, from, to, count });
}

/**
 * 手持ちの1枚を、割り切れる1段下の額面に崩す(1000→500、500→100、100→25、25→5、10→5、5→2.5)。
 * 2.5は両替で受け取れないので、5を崩すのは、自動BETの中だけでする。
 */
function breakCoin(ledger: BetLedger, owner: ChipOwner, value: ChipDenomination) {
  const into = descending.find((coin) => coin < value && value % coin === 0)!;
  if (into !== CHIP_AMOUNT_UNIT) return exchangeChips(ledger, owner, value, into, 1);
  const wallet = ledger.wallets[owner];
  const held = {
    ...wallet.held,
    [value]: wallet.held[value] - 1,
    [into]: wallet.held[into] + value / into,
  };
  return { ...ledger, wallets: { ...ledger.wallets, [owner]: { ...wallet, held } } };
}

export function fundStake(ledger: BetLedger, owner: ChipOwner, amount: number) {
  let available = ledger;
  let remaining = amount;
  const values: ChipDenomination[] = [];
  const reserved = { ...EMPTY_CHIP_COUNTS };
  while (remaining > 0) {
    const held = available.wallets[owner].held;
    for (const value of descending) {
      let used = Math.min(Math.floor(remaining / value), held[value] - reserved[value]);
      // 2.5は、端数を置く分だけ使う(5の倍数の残りに、端数を作らない)。
      if (value === CHIP_AMOUNT_UNIT && used && (remaining - used * value) % AUTO_AMOUNT_UNIT)
        used--;
      for (let index = 0; index < used; index++) values.push(value);
      reserved[value] += used;
      remaining -= used * value;
    }
    if (remaining === 0) break;
    const larger = CHIP_DENOMINATIONS.find(
      (coin) => coin > remaining && held[coin] > reserved[coin],
    );
    if (!larger) return;
    const broken = breakCoin(available, owner, larger);
    if (broken === available) return;
    available = broken;
  }
  return { ledger: available, values };
}

function autoStake(
  ledger: BetLedger,
  owner: ChipOwner,
  amount: number,
  random: () => number,
  variant: RouletteVariant,
) {
  const funded = fundStake(ledger, owner, amount);
  if (!funded) return ledger;
  const placed = ledger.bets.filter((chip) => chip.owner === owner);
  const bets = compatibleAutoBetTargets(boardBets(variant), placed, variant);
  const bet = bets[Math.floor(random() * bets.length)];
  if (!bet) return ledger;
  return applyBetCommand(
    funded.ledger,
    owner,
    {
      type: "place",
      betId: bet.id,
      values: funded.values,
    },
    false,
    variant,
  );
}

export function updateStake(
  match: DeathmatchState,
  ledger: BetLedger,
  owner: ChipOwner,
  confirmed?: boolean,
): DeathmatchState {
  const player = match.players[owner];
  if (!player) return match;
  return {
    ...match,
    players: {
      ...match.players,
      [owner]: {
        ...player,
        stake: roundStake(ledger, owner),
        confirmed: confirmed ?? player.confirmed,
      },
    },
  };
}

export function closeBetting(
  match: DeathmatchState,
  ledger: BetLedger,
  random: () => number,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
) {
  let next = ledger;
  const players = { ...match.players };
  for (const [owner, player] of participants(match)) {
    if (player.eliminated) continue;
    const required = requiredStake(match, owner);
    const missing = Math.max(0, required - player.stake);
    if (missing) next = autoStake(next, owner, missing, random, variant);
    const stake = roundStake(next, owner);
    if (stake < required) return null;
    players[owner] = {
      ...player,
      confirmed: true,
      stake,
      autoBet: missing,
      totalBet: player.totalBet + stake,
    };
  }
  return { ledger: next, match: { ...match, players, endsAt: null } };
}

export function finishRound(
  match: DeathmatchState,
  ledger: BetLedger,
  settings: DeathmatchSettings,
  now: number,
): DeathmatchState {
  const players = { ...match.players };
  const survivors: ChipOwner[] = [];
  const eliminated: { owner: ChipOwner; assets: number; totalBet: number }[] = [];
  for (const [owner, player] of participants(match)) {
    if (player.eliminated) continue;
    const assets = chipValue(ledger.wallets[owner].held);
    const out = assets === 0 || assets < match.nextMinimumBet;
    players[owner] = { ...player, assets, eliminated: out };
    if (out) eliminated.push({ owner, assets, totalBet: player.totalBet });
    else survivors.push(owner);
  }
  if (survivors.length <= 1) {
    eliminated.sort((a, b) => b.assets - a.assets || b.totalBet - a.totalBet);
    const first = eliminated[0];
    const winners = survivors.length
      ? survivors
      : eliminated
          .filter((player) => player.assets === first.assets && player.totalBet === first.totalBet)
          .map(({ owner }) => owner);
    return { ...match, players, result: { kind: winners.length > 1 ? "draw" : "win", winners } };
  }
  const roundNumber = match.roundNumber + 1;
  for (const owner of survivors) {
    players[owner] = { ...players[owner]!, confirmed: false, stake: 0, autoBet: 0 };
  }
  return {
    ...match,
    players,
    roundNumber,
    minimumBet: match.nextMinimumBet,
    nextMinimumBet: minimumBet(settings, roundNumber + 1),
    endsAt: now + settings.betDurationSeconds * 1000,
  };
}
