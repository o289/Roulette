import type {
  SplenderGemAsset,
  SplenderPublicPlayer,
  SplenderPublicState,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import {
  amounts,
  arrange,
  type PayoutSummaryRow,
} from "../common/presentation/payout-summary/payout-summary-model.ts";
import { gemImageUrl } from "./card-artwork.ts";

/** 精算表に出す、宝石の画像の場所。 */
export const gemAssetImage = (asset: string) => gemImageUrl(asset as SplenderGemAsset);

/** SPLENDER ROULETTE の精算表の行。 */
export function splenderPayoutRows({
  settlements,
  players,
  self,
}: {
  settlements: SplenderPublicState["settlements"];
  players: readonly SplenderPublicPlayer[];
  self: ChipOwner;
}): PayoutSummaryRow[] {
  return arrange(
    players.map((player) => {
      const own = settlements.filter((item) => item.owner === player.id);
      // BET後は資産の種類が固定されるので、1人の賭けは同じ資産になる。
      const asset = own[0]?.asset ?? ("coin" as const);
      const total = own.length
        ? {
            bet: own.reduce((sum, item) => sum + item.stake, 0),
            back: own.reduce((sum, item) => sum + item.payout, 0),
          }
        : undefined;
      return {
        owner: player.id,
        name: player.name,
        self: player.id === self,
        asset,
        ...amounts(total),
        holding: asset === "coin" ? purseTotal(player.balance.coin) : player.balance[asset],
      };
    }),
  );
}
