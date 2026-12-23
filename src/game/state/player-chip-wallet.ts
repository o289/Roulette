import type { RouletteVariant } from "../../../shared/roulette.ts";
import { addBetBatch, undoBetChip, type PlacedBetChip } from "./board-bets.ts";
import {
  CHIP_DENOMINATIONS,
  CHIP_OWNERS,
  isChipDenomination,
  type ChipDenomination,
  type ChipOwner,
} from "./chip-model.ts";
import { quoteExchange } from "./chip-exchange.ts";
import type { DirectPayout, WinningBet } from "./roulette-settlement.ts";

export type ChipCounts = Readonly<Record<ChipDenomination, number>>;
type PlayerWallet = { held: ChipCounts; selected: readonly ChipDenomination[] };
type Wallets = Readonly<Record<ChipOwner, PlayerWallet>>;
type Round = { bets: readonly PlacedBetChip[]; wallets: Wallets };
type WalletAction =
  | { type: "clearSelections" }
  | {
      type: "select";
      owner: ChipOwner;
      value: ChipDenomination;
      held?: ChipCounts;
      unlimited?: boolean;
    }
  | { type: "clear" | "undo"; owner: ChipOwner; unlimited?: boolean }
  | {
      type: "place";
      owner: ChipOwner;
      betId: string;
      batchId: string;
      values: readonly ChipDenomination[];
      variant?: RouletteVariant;
    }
  | {
      type: "exchange";
      owner: ChipOwner;
      from: ChipDenomination;
      to: ChipDenomination;
      count: number;
    }
  | {
      type: "settle";
      bets: readonly PlacedBetChip[];
      winning: readonly WinningBet[];
      directPayouts?: readonly DirectPayout[];
      directCharges?: readonly DirectPayout[];
    };

export const EMPTY_CHIP_COUNTS: ChipCounts = { 1: 0, 10: 0, 100: 0, 1000: 0 };
// ローカルデモの初期所持コイン。BETパネルの例と同じ構成。
const OPENING_CHIP_COUNTS: ChipCounts = { 1: 50, 10: 35, 100: 120, 1000: 15 };
const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

export function countChips(values: readonly ChipDenomination[]): ChipCounts {
  const counts = { ...EMPTY_CHIP_COUNTS };
  for (const value of values) counts[value]++;
  return counts;
}

/** 手持ちから額を引く。ちょうど出せない時は、大きいチップを1枚崩しておつりを戻す。 */
function takeValue(counts: ChipCounts, amount: number): ChipCounts {
  const held = { ...counts };
  const ascending = [...CHIP_DENOMINATIONS].sort((a, b) => a - b);
  let rest = amount;
  while (rest > 0) {
    const fit = ascending
      .filter((value) => value <= rest && held[value] > 0)
      .at(-1);
    const value =
      fit ?? ascending.find((coin) => coin > rest && held[coin] > 0);
    if (value === undefined) throw new RangeError("Not enough chips to pay");
    held[value]--;
    rest -= value;
  }
  // 払いすぎた分(rest が負)を、おつりとして戻す。
  for (const value of [...ascending].reverse()) {
    while (-rest >= value) {
      held[value]++;
      rest += value;
    }
  }
  return held;
}

export function createPlayerRound(
  openingWallet: (owner: ChipOwner) => ChipCounts = () => OPENING_CHIP_COUNTS,
): Round {
  const wallets = Object.fromEntries(
    owners.map((owner) => [
      owner,
      { held: openingWallet(owner), selected: [] },
    ]),
  ) as unknown as Wallets;
  return { wallets, bets: [] };
}

export function updatePlayerRound(round: Round, action: WalletAction): Round {
  if (action.type === "clearSelections") {
    const wallets = { ...round.wallets };
    for (const owner of owners) {
      if (wallets[owner].selected.length)
        wallets[owner] = { ...wallets[owner], selected: [] };
    }
    return { ...round, wallets };
  }
  if (action.type === "settle") {
    // 完了通知の重複や古いラウンドによる二重払いを防ぐ。
    if (round.bets !== action.bets) return round;
    const wallets = { ...round.wallets };
    for (const owner of owners)
      wallets[owner] = { held: wallets[owner].held, selected: [] };
    for (const { players } of action.winning) {
      for (const player of players) {
        const held = { ...wallets[player.owner].held };
        for (const coin of [...player.stake, ...player.payout])
          held[coin.amount]++;
        wallets[player.owner] = { held, selected: [] };
      }
    }
    for (const { owner, values } of action.directPayouts ?? []) {
      const held = { ...wallets[owner].held };
      for (const value of values) held[value]++;
      wallets[owner] = { held, selected: [] };
    }
    for (const { owner, amount } of action.directCharges ?? []) {
      wallets[owner] = {
        held: takeValue(wallets[owner].held, amount),
        selected: [],
      };
    }
    return { bets: [], wallets };
  }
  const { owner } = action;
  const wallet = round.wallets[owner];
  const update = (next: PlayerWallet, bets = round.bets) => ({
    bets,
    wallets: { ...round.wallets, [owner]: next },
  });

  switch (action.type) {
    case "exchange": {
      const quote = quoteExchange(
        wallet.held,
        action.from,
        action.to,
        action.count,
        countChips(wallet.selected)[action.from],
      );
      return quote ? update({ ...wallet, held: quote.held }) : round;
    }
    case "select":
      return !action.unlimited &&
        countChips(wallet.selected)[action.value] >=
          (action.held ?? wallet.held)[action.value]
        ? round
        : update({ ...wallet, selected: [...wallet.selected, action.value] });
    case "clear":
      return wallet.selected.length
        ? update({ ...wallet, selected: [] })
        : round;
    case "undo": {
      if (wallet.selected.length)
        return update({ ...wallet, selected: wallet.selected.slice(0, -1) });
      const bets = undoBetChip(round.bets, owner);
      if (bets === round.bets) return round;
      if (action.unlimited) return update(wallet, bets);
      const kept = new Set(bets);
      const held = { ...wallet.held };
      for (const chip of round.bets) {
        if (!kept.has(chip) && isChipDenomination(chip.amount))
          held[chip.amount]++;
      }
      return update({ ...wallet, held }, bets);
    }
    case "place": {
      if (action.values !== wallet.selected) return round;
      return placePlayerBet(round, action, false, action.variant);
    }
  }
}

export function placePlayerBet(
  round: Round,
  action: Extract<WalletAction, { type: "place" }>,
  unlimited = false,
  variant?: RouletteVariant,
): Round {
  const { owner, values, betId, batchId } = action;
  const wallet = round.wallets[owner];
  const counts = countChips(values);
  const held = unlimited
    ? wallet.held
    : {
        1: wallet.held[1] - counts[1],
        10: wallet.held[10] - counts[10],
        100: wallet.held[100] - counts[100],
        1000: wallet.held[1000] - counts[1000],
      };
  if (Object.values(held).some((count) => count < 0)) return round;
  const bets = addBetBatch(
    round.bets,
    { playerId: owner, betId, batchId, denominations: values },
    true,
    variant,
  );
  return bets === round.bets
    ? round
    : {
        bets,
        wallets: { ...round.wallets, [owner]: { held, selected: [] } },
      };
}
