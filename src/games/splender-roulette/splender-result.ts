import {
  SPLENDER_ASSETS,
  type SplenderGemAsset,
  type SplenderPublicState,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardLevel } from "../../../shared/games/splender-roulette/card-face.ts";

/** 結果の順位表に出す、1人分の表示データ。 */
export type SplenderResultRow = {
  id: SplenderPublicState["players"][number]["id"];
  rank: number;
  name: string;
  points: number;
  /** 宝石の数(種類別)。万能宝石を含む。 */
  gems: Record<SplenderGemAsset, number>;
  /** 所有カードの枚数(Lv別)。 */
  cards: Record<CardLevel, number>;
};

export const SPLENDER_RESULT_GEMS = SPLENDER_ASSETS.filter(
  (asset): asset is SplenderGemAsset => asset !== "coin",
);
export const SPLENDER_RESULT_LEVELS: readonly CardLevel[] = [1, 2, 3];

/**
 * 公開状態から、結果の順位表の表示データを作る。順位が決まっていない(`ranks` がない)ときは null。
 * 順位はサーバーが決めた `ranks` をそのまま使い、画面側では決め直さない。
 */
export function splenderResultRows(state: SplenderPublicState): SplenderResultRow[] | null {
  if (!state.ranks) return null;
  return state.ranks.flatMap(({ id, rank }) => {
    const player = state.players.find((entry) => entry.id === id);
    if (!player) return [];
    return [
      {
        id,
        rank,
        name: player.name,
        points: player.points,
        gems: Object.fromEntries(
          SPLENDER_RESULT_GEMS.map((gem) => [gem, player.balance[gem]]),
        ) as Record<SplenderGemAsset, number>,
        cards: Object.fromEntries(
          SPLENDER_RESULT_LEVELS.map((level) => [
            level,
            player.owned.filter((card) => card.level === level).length,
          ]),
        ) as Record<CardLevel, number>,
      },
    ];
  });
}

/** 1位のプレイヤー。SPLENDER ROULETTE は、規定点に達した1人が必ず1位になる。 */
export function splenderWinners(rows: readonly SplenderResultRow[]) {
  return rows.filter(({ rank }) => rank === 1);
}
