import type { ChipDenomination } from "./games/common/state/chip-model.ts";

/**
 * BETフェーズの命令の、共通の形。ROULETTE と SPLENDER ROULETTE が使う。
 * - 命令は3つ: 置く(`place`)、取り消す(`undo`)、確定(`confirmBet`)。
 * - 置くものは、コインなら額面の列(`values`)、宝石(SPLENDER 専用)なら種類と個数。
 * 通信の形は、ゲームごとに、いまのまま(ROULETTE は `place { betId, values }`、
 * SPLENDER は `place { betId, bet }`)。この型は、サーバーの共通の流れが読む形で、`toBetCommand` で変換する。
 */
export type ChipStake = { asset: "coin"; values: ChipDenomination[] };
export type GemStake<Gem extends string> = { asset: Gem; count: number };
/** `Gem` は、そのゲームで使う宝石の種類。ROULETTE は宝石を持たないので、既定は `never`。 */
export type BetStake<Gem extends string = never> = [Gem] extends [never]
  ? ChipStake
  : ChipStake | GemStake<Gem>;

export type BetCommand<Gem extends string = never> =
  | { type: "place"; betId: string; stake: BetStake<Gem> }
  | { type: "undo" }
  | { type: "confirmBet" };

export const chipStake = (values: readonly ChipDenomination[]): ChipStake => ({
  asset: "coin",
  values: [...values],
});

type RoulettePlace = { type: "place"; betId: string; values: readonly ChipDenomination[] };
type StakePlace<Gem extends string> = { type: "place"; betId: string; bet: BetStake<Gem> };

/**
 * ゲームごとの通信の形を、共通の `BetCommand` に直す。BETフェーズの命令でなければ `null`。
 * 中身の検証(額面、保有、BET先)は、しない。置けるかは、共通の流れの中で判定する。
 */
export function toBetCommand<Gem extends string = never>(command: {
  type: string;
  [key: string]: unknown;
}): BetCommand<Gem> | null {
  switch (command.type) {
    case "place": {
      const { betId } = command as RoulettePlace | StakePlace<Gem>;
      if ("values" in command)
        return { type: "place", betId, stake: chipStake((command as RoulettePlace).values) };
      if ("bet" in command)
        return { type: "place", betId, stake: (command as StakePlace<Gem>).bet };
      return null;
    }
    case "undo":
    case "confirmBet":
      return { type: command.type };
    default:
      return null;
  }
}
