import "../../styles/splender-match-result.css";
import { CHIP_OWNERS } from "../state/chip-model.ts";
import { MatchOutcomeFlow, MatchResultsShell } from "../presentation/match-result-frame.tsx";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import {
  SPLENDER_RESULT_GEMS,
  SPLENDER_RESULT_LEVELS,
  splenderWinners,
  type SplenderResultRow,
} from "./splender-result.ts";

const MODE_NAME = "SPLENDER ROULETTE";

/**
 * SPLENDER ROULETTE の試合結果。ROULETTE と同じ部品(`MatchOutcomeFlow` / `MatchResultsShell`)で、
 * 勝敗の演出と最終結果を出す。結果の表だけが、このゲーム用(順位、ポイント、宝石、所有カード)。
 */
export function SplenderMatchOutcome({
  rows,
  owner,
  finishedAt,
  audio,
  volume,
  onVictory,
  onReturnToWaiting,
  returnStatus,
  returnPending,
  onRematch,
  rematchDisabled,
}: {
  rows: readonly SplenderResultRow[];
  owner: SplenderResultRow["id"];
  finishedAt?: number;
  audio?: AudioContext | null;
  volume?: number;
  onVictory(elapsed: number): (() => void) | undefined;
  onReturnToWaiting(): void;
  returnStatus?: string;
  returnPending?: boolean;
  onRematch?: () => void;
  rematchDisabled?: boolean;
}) {
  const winners = splenderWinners(rows);
  const win = winners.some(({ id }) => id === owner);
  const winnerText = winners.map(({ name }) => name).join(" / ");
  const me = rows.find(({ id }) => id === owner);
  return (
    <MatchOutcomeFlow
      modeName={MODE_NAME}
      win={win}
      subtitle={win ? (me?.name ?? "") : `勝者 · ${winnerText}`}
      finishedAt={finishedAt}
      skipOutcome={false}
      audio={audio}
      volume={volume}
      onVictory={onVictory}
    >
      {(resultsAt) => (
        <MatchResultsShell
          className="match-results"
          modeName={MODE_NAME}
          draw={false}
          winnerText={winnerText}
          resultsAt={resultsAt}
          onReturnToWaiting={onReturnToWaiting}
          returnStatus={returnStatus}
          returnPending={returnPending}
          onRematch={onRematch}
          rematchDisabled={rematchDisabled}
        >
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
        </MatchResultsShell>
      )}
    </MatchOutcomeFlow>
  );
}
