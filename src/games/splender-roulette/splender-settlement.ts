import {
  GEM_CHIP_AMOUNT,
  planSettlement,
  type PayoutPlayer,
  type SettlementCoin,
  type SettlementPlan,
  type WinningBet,
} from "../../../shared/games/common/state/roulette-settlement.ts";
import { makeDenominations } from "../../../shared/games/common/state/roulette-settlement.ts";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import type { ChipDenomination, ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { splenderBoardBet } from "../../../shared/games/splender-roulette/payout.ts";
import type {
  SplenderAsset,
  SplenderBet,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";

/** 盤に置くチップ1枚。`kind` は、コインなら `coin`、宝石なら賭けた宝石の種類(万能宝石は `wild`)。 */
export type SplenderPlacedChip = PlacedBetChip & { kind: SplenderAsset };
type OwnedBet = Omit<SplenderBet, "values"> & {
  owner: ChipOwner;
  values?: readonly ChipDenomination[];
};

/**
 * SPLENDER のBET(公開状態の `bets`)を、盤に置く実際のチップにする。
 * コインは置いた額面ごとに1枚、宝石は1個につき1枚(単位は1)。
 */
export function splenderBoardChips(bets: readonly OwnedBet[]): SplenderPlacedChip[] {
  return bets.flatMap(({ id, owner, betId, asset, amount, values }) => {
    const amounts =
      asset === "coin"
        ? values?.length
          ? values
          : makeDenominations(amount)
        : Array.from({ length: amount }, () => GEM_CHIP_AMOUNT);
    return amounts.map((value, index) => ({
      id: `${id}:${index}`,
      batchId: id,
      owner,
      betId,
      amount: value,
      kind: asset,
    }));
  });
}

export type SplenderSettlement = {
  plan: SettlementPlan;
  /** 配当のチップ(`payout:` で始まる id)の種類。盤のチップと同じ形で、描画側が色を決めるのに使う。 */
  payoutKinds: ReadonlyMap<string, SplenderAsset>;
};

/**
 * 当たりの出目から、チップの回収と配当の計画を作る。
 * 勝ち負けの振り分けとコインの配当は、ROULETTE と同じ計画(`planSettlement`)を、SPLENDER の倍率で使う。
 * 宝石は1個が1単位なので、配当を額面に分けず、1個ずつのチップにする。
 * 万能宝石は、サーバーのルールどおり、配当の倍率(元金を除いた分)が半分(切り捨て)になる。
 */
export function planSplenderSettlement(
  chips: readonly SplenderPlacedChip[],
  pocket: number,
): SplenderSettlement {
  const kinds = new Map(chips.map(({ id, kind }) => [id, kind]));
  const base = planSettlement(chips, pocket, "jewelry", splenderBoardBet);
  const payoutKinds = new Map<string, SplenderAsset>();
  let nextId = 0;
  const ids = new Set(chips.map(({ id }) => id));
  const winning: WinningBet[] = base.winning.map((entry) => {
    const players: PayoutPlayer[] = entry.players.map((player) => {
      const asset = kinds.get(player.stake[0]?.id) ?? "coin";
      if (asset === "coin") {
        for (const coin of player.payout) payoutKinds.set(coin.id, "coin");
        return player;
      }
      const stake = player.stake.reduce((sum, coin) => sum + coin.amount, 0);
      const multiplier =
        asset === "wild" ? Math.floor(entry.bet.multiplier / 2) : entry.bet.multiplier;
      const payout: SettlementCoin[] = Array.from({ length: stake * multiplier }, () => {
        let id: string;
        do id = `payout:${nextId++}`;
        while (ids.has(id));
        payoutKinds.set(id, asset);
        return {
          id,
          batchId: "round-payout",
          owner: player.owner,
          betId: entry.bet.id,
          amount: GEM_CHIP_AMOUNT,
        };
      });
      return { ...player, payout, amount: payout.length };
    });
    return { ...entry, players, total: players.reduce((sum, player) => sum + player.amount, 0) };
  });
  winning.sort((a, b) => a.total - b.total || a.bet.id.localeCompare(b.bet.id));
  return { plan: { ...base, winning }, payoutKinds };
}
