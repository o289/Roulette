import { CHIP_OWNERS } from "../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenPublicState } from "../../../shared/games/grand-seven/protocol.ts";
import { MatchOutcomeFlow, MatchResultsShell } from "../common/presentation/match-result-frame.tsx";

const MODE_NAME = "GRAND SEVEN";
const noCoins = () => undefined;

/** 勝敗の表示の後に、順位の表と再戦を出す。順位はサーバーの値を使う。 */
export function GrandSevenMatchResult({
  state,
  audio,
  connected,
  onRematch,
  onReturn,
  returnStatus,
  returnPending,
}: {
  state: GrandSevenPublicState;
  audio?: AudioContext | null;
  connected: boolean;
  onRematch(): void;
  onReturn(): void;
  returnStatus?: string;
  returnPending?: boolean;
}) {
  const rows = [...state.players].sort((a, b) => a.rank - b.rank);
  const winners = rows.filter(({ rank }) => rank === 1);
  const win = winners.some(({ id }) => id === state.me);
  const winnerText = winners.map(({ name }) => name).join(" / ");
  return (
    <MatchOutcomeFlow
      modeName={MODE_NAME}
      win={win}
      subtitle={win ? "あなたの勝ちです" : `勝者 · ${winnerText}`}
      finishedAt={state.finishedAt}
      skipOutcome={false}
      audio={audio}
      onVictory={noCoins}
    >
      {(resultsAt) => (
        <MatchResultsShell
          className="match-results"
          modeName={MODE_NAME}
          draw={false}
          winnerText={winnerText}
          isHost={state.host === state.me}
          resultsAt={resultsAt}
          onReturnToWaiting={onReturn}
          returnStatus={returnStatus}
          returnPending={returnPending}
          onRematch={onRematch}
          rematchDisabled={!connected || returnPending}
        >
          <table className="match-results-table">
            <thead>
              <tr>
                <th scope="col">順位</th>
                <th scope="col">プレイヤー</th>
                <th scope="col">所持チップ</th>
                <th scope="col">累計BET</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((player) => (
                <tr key={player.id}>
                  <td className={player.rank === 1 ? "match-winner" : undefined}>{player.rank}</td>
                  <th scope="row">
                    <i style={{ background: CHIP_OWNERS[player.id].color }} />
                    {player.name}
                  </th>
                  <td>{player.balance.toLocaleString("ja-JP")}</td>
                  <td>{player.totalBet.toLocaleString("ja-JP")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </MatchResultsShell>
      )}
    </MatchOutcomeFlow>
  );
}
