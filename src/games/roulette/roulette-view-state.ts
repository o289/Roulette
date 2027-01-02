/** 共通の部屋の状態と卓の状態を、画面が読む1つの状態にまとめる。 */
import { EMPTY_CHIP_COUNTS } from "../../../shared/games/common/state/player-chip-wallet.ts";
import type {
  RouletteTableSnapshot,
  RouletteViewSnapshot,
} from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import { waitingSettings } from "./waiting-settings.ts";

/** 試合中。参加者は共通の部屋、回の番号と試合の状態は卓のもの。 */
export function tableView(
  common: RoomSnapshot,
  table: RouletteTableSnapshot,
): RouletteViewSnapshot {
  return { ...table, ...common, round: table.round };
}

/** 開始前。卓がないので、盤が空の待機の状態を作る。 */
export function waitingView(common: RoomSnapshot): RouletteViewSnapshot {
  return {
    ...common,
    ...(common.role && {
      room: { phase: "waiting" as const, settings: waitingSettings(common.floor) },
    }),
    round: { id: common.round.id, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    held: EMPTY_CHIP_COUNTS,
  };
}
