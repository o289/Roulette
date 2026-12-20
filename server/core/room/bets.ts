import type { RouletteVariant } from "../../../shared/roulette.ts";
import type { RoomCommand } from "../../../shared/protocol.ts";
import { CHIP_DENOMINATIONS, type ChipOwner } from "../../../src/game/state/chip-model.ts";
import {
  createPlayerRound,
  placePlayerBet,
  updatePlayerRound,
} from "../../../src/game/state/player-chip-wallet.ts";
import {
  planSettlement,
  type SettlementPlan,
} from "../../../src/game/state/roulette-settlement.ts";

export type BetLedger = ReturnType<typeof createPlayerRound>;
type BetCommand = Extract<RoomCommand, { type: "place" }> | { type: "undo" };
const openingWallets = createPlayerRound().wallets;

export function applyBetCommand(
  ledger: BetLedger,
  owner: ChipOwner,
  command: BetCommand,
  unlimited = false,
  variant?: RouletteVariant,
): BetLedger {
  if (command.type === "undo") return updatePlayerRound(ledger, { type: "undo", owner, unlimited });
  return placePlayerBet(
    ledger,
    { ...command, owner, batchId: crypto.randomUUID() },
    unlimited,
    variant,
  );
}

export function prepareSettlement(
  ledger: BetLedger,
  number: number,
  variant?: RouletteVariant,
): SettlementPlan {
  return planSettlement(ledger.bets, number, variant);
}

export function settleBets(ledger: BetLedger, plan: SettlementPlan): BetLedger {
  return updatePlayerRound(ledger, {
    type: "settle",
    bets: ledger.bets,
    winning: plan.winning,
    directPayouts: plan.directPayouts,
  });
}

export function canReleaseSeat(ledger: BetLedger, owner: ChipOwner): boolean {
  return (
    !ledger.bets.some((chip) => chip.owner === owner) &&
    CHIP_DENOMINATIONS.every(
      (value) => ledger.wallets[owner].held[value] === openingWallets[owner].held[value],
    )
  );
}
