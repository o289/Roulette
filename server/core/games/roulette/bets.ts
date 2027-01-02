import { chipStake, type BetCommand } from "../../../../shared/games/common/bet-command.ts";
import {
  DEFAULT_ROULETTE_VARIANT,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";
import { runBetCommand, type BetBook } from "../../betting/bet-flow.ts";
import type { RouletteCommand } from "../../../../shared/games/roulette/roulette-protocol.ts";
import {
  CHIP_DENOMINATIONS,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  placePlayerBet,
  updatePlayerRound,
} from "../../../../shared/games/common/state/player-chip-wallet.ts";
import {
  planSettlement,
  type SettlementPlan,
} from "../../../../shared/games/common/state/roulette-settlement.ts";

export type BetLedger = ReturnType<typeof createPlayerRound>;
type RoomBetCommand = Extract<RouletteCommand, { type: "place" }> | { type: "undo" };
const openingWallets = createPlayerRound().wallets;

/** ROULETTE の台帳(チップ1枚ずつ)を、共通のBETの流れ(`bet-flow.ts`)に渡すアダプター。 */
function ledgerBook(unlimited: boolean, variant?: RouletteVariant): BetBook<BetLedger> {
  const changed = (before: BetLedger, after: BetLedger) => (after === before ? null : after);
  return {
    placed: (ledger, owner) => ledger.bets.filter((chip) => chip.owner === owner),
    place: (ledger, owner, betId, stake) =>
      changed(
        ledger,
        placePlayerBet(
          ledger,
          {
            type: "place",
            owner,
            betId,
            batchId: crypto.randomUUID(),
            values: stake.values,
          },
          unlimited,
          variant,
        ),
      ),
    undo: (ledger, owner) =>
      changed(ledger, updatePlayerRound(ledger, { type: "undo", owner, unlimited })),
  };
}

export function applyBetCommand(
  ledger: BetLedger,
  owner: ChipOwner,
  command: RoomBetCommand,
  unlimited = false,
  variant?: RouletteVariant,
): BetLedger {
  const betCommand: BetCommand =
    command.type === "undo"
      ? { type: "undo" }
      : {
          type: "place",
          betId: command.betId,
          stake: chipStake(command.values),
        };
  const next = runBetCommand(
    ledgerBook(unlimited, variant),
    ledger,
    owner,
    betCommand,
    variant ?? DEFAULT_ROULETTE_VARIANT,
  );
  return next ? next.state : ledger;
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
    directCharges: plan.directCharges,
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
