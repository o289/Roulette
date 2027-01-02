/**
 * 共通の部屋で動く間の、ROULETTE の状態の組み立てと片付け。
 */
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
} from "../../../../shared/games/common/state/player-chip-wallet.ts";
import type { SettlementPlan } from "../../../../shared/games/common/state/roulette-settlement.ts";
import { purseTotal } from "../../../../shared/games/common/chip-purse.ts";
import type { PublicRoomSettings } from "../../../../shared/games/roulette/public-room-state.ts";
import type { RouletteSnapshotFields } from "../../../../shared/games/roulette/roulette-protocol.ts";
import type { RoomState } from "../../room/room-state.ts";
import { settleBets } from "./bets.ts";
import { publicBluff } from "./modes/bluff/round.ts";

/** 試合の状態を消し、待機の状態にする。 */
export function resetRouletteState(state: RoomState, settings: PublicRoomSettings["settings"]) {
  state.bluff = undefined;
  state.practice = undefined;
  state.deathmatch = undefined;
  state.statistics = undefined;
  state.settlement = null;
  state.wheel = null;
  state.ledger = createPlayerRound(() => EMPTY_CHIP_COUNTS);
  state.round = { id: state.round.id + 1, phase: "open" };
  state.room = { phase: "waiting", settings };
}

/** 配当を受け取った後の手持ち。台帳は変えずに、精算表のために先に計算する。 */
function holdingsAfter(
  ledger: RoomState["ledger"],
  settlement: SettlementPlan,
  players: readonly ChipOwner[],
): Partial<Record<ChipOwner, number>> {
  const settled = settleBets(ledger, settlement);
  return Object.fromEntries(
    [...new Set([...players, ...ledger.bets.map((chip) => chip.owner)])].map((owner) => [
      owner,
      purseTotal(settled.wallets[owner].held),
    ]),
  );
}

/** 部屋の状態のうち、ROULETTE の項目。 */
export function rouletteSnapshot(
  state: RoomState,
  owner: ChipOwner,
  players: readonly ChipOwner[],
): RouletteSnapshotFields {
  const { round, wheel, settlement, ledger } = state;
  return {
    ...(round.phase === "finished" && state.statistics && { statistics: state.statistics }),
    ...(state.bluff && {
      bluff: publicBluff(
        state.bluff,
        round.phase,
        owner,
        state.deathmatch?.players[owner]?.eliminated === false,
      ),
    }),
    round,
    wheel,
    settlement,
    ...(round.phase === "settling" &&
      settlement && { holdings: holdingsAfter(ledger, settlement, players) }),
    bets: ledger.bets,
    held: state.room?.phase === "waiting" ? EMPTY_CHIP_COUNTS : ledger.wallets[owner].held,
    ...(state.room && {
      room: state.room,
      deathmatch: state.deathmatch,
      practice: state.practice && {
        ...state.practice,
        playerCount: Object.keys(state.sessions).length,
      },
    }),
  };
}
