import { CHIP_OWNERS } from "../../../shared/games/common/state/chip-model.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import {
  SPLENDER_RESULT_GEMS,
  SPLENDER_RESULT_LEVELS,
  type SplenderResultRow,
} from "./splender-result.ts";

/** SPLENDER ROULETTE の結果の表(順位、ポイント、宝石、所有カード)。 */
export function SplenderResultTable({ rows }: { rows: readonly SplenderResultRow[] }) {
  return (
    <table className="match-results-table splender-result-table">
      <thead>
        <tr>
          <th scope="col">順位</th>
          <th scope="col">プレイヤー</th>
          <th scope="col">ポイント</th>
          <th scope="col">宝石(種類別)</th>
          <th scope="col">所有カード(Lv別)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const winner = row.rank === 1;
          return (
            <tr key={row.id}>
              <td className={winner ? "match-winner" : undefined}>{row.rank}</td>
              <th scope="row">
                <i style={{ background: CHIP_OWNERS[row.id].color }} />
                {row.name}
              </th>
              <td className={winner ? "match-winner" : undefined}>{row.points}</td>
              <td className="splender-result-items">
                <div>
                  {SPLENDER_RESULT_GEMS.map((gem) => (
                    <span key={gem}>
                      {GEM_CHIP_KINDS[gem].label} {row.gems[gem]}
                    </span>
                  ))}
                </div>
              </td>
              <td className="splender-result-items">
                <div>
                  {SPLENDER_RESULT_LEVELS.map((level) => (
                    <span key={level}>
                      Lv{level} {row.cards[level]}枚
                    </span>
                  ))}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
