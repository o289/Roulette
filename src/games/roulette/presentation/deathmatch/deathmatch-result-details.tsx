import type {
  DeathmatchState,
  DeathmatchStatistics,
} from "../../../../../shared/games/roulette/public-room-state.ts";
import {
  CHIP_OWNERS,
  type ChipOwner,
} from "../../../../../shared/games/common/state/chip-model.ts";
import { playerLabel } from "../../../common/player-label.ts";
import { AssetHistory } from "./asset-history.tsx";

const format = new Intl.NumberFormat("ja-JP");

/** DEATH MATCH の結果の中身: 集計、プレイヤーの表、資産の推移。 */
export function DeathmatchResultDetails({
  match,
  statistics,
}: {
  match: DeathmatchState;
  statistics?: DeathmatchStatistics;
}) {
  const draw = match.result?.kind === "draw";
  const winners = match.result?.winners ?? [];
  const rows = Object.entries(match.players) as [
    ChipOwner,
    NonNullable<DeathmatchState["players"][ChipOwner]>,
  ][];
  const totalStake = rows.reduce((total, [, player]) => total + player.totalBet, 0);

  return (
    <>
      <dl className="match-summary">
        <div>
          <dt>全ラウンド数</dt>
          <dd>{format.format(match.roundNumber)}</dd>
        </div>
        <div>
          <dt>最大配当額{statistics?.partial ? "（記録分）" : ""}</dt>
          <dd>{statistics ? format.format(statistics.maxPayout) : "—"}</dd>
        </div>
        <div>
          <dt>全プレイヤーの総BET額</dt>
          <dd>{format.format(totalStake)}</dd>
        </div>
      </dl>
      <table className="match-results-table">
        <thead>
          <tr>
            <th scope="col">プレイヤー</th>
            <th scope="col">結果</th>
            <th scope="col">残存資産</th>
            <th scope="col">累計BET額</th>
            <th scope="col">最終状態</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([owner, player]) => {
            const winner = winners.includes(owner);
            const lastRound = statistics?.series[owner]?.at(-1)?.round;
            return (
              <tr key={owner}>
                <th scope="row">
                  <i style={{ background: CHIP_OWNERS[owner].color }} />
                  {playerLabel(owner, match.npcs?.[owner])}
                </th>
                <td className={winner ? "match-winner" : undefined}>
                  {winner ? (draw ? "DRAW" : "WINNER") : "LOSER"}
                </td>
                <td>{format.format(player.assets)}</td>
                <td>{format.format(player.totalBet)}</td>
                <td>
                  {player.eliminated
                    ? lastRound
                      ? `ラウンド ${lastRound} で脱落`
                      : "脱落"
                    : "生存"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {statistics && (
        <AssetHistory statistics={statistics} rounds={match.roundNumber} npcs={match.npcs} />
      )}
    </>
  );
}
