import { getGameMode } from "../../../../../shared/games/roulette/settings.ts";
import { requiredStake } from "../../../../../shared/games/roulette/public-room-state.ts";
import type {
  RouletteCommand,
  RouletteViewSnapshot,
} from "../../../../../shared/games/roulette/roulette-protocol.ts";
import {
  CHIP_OWNERS,
  type ChipOwner,
} from "../../../../../shared/games/common/state/chip-model.ts";
import { playerLabel } from "../../../common/player-label.ts";
import { MatchCountdown } from "../../../common/presentation/match-countdown.tsx";
import "../../../../styles/deathmatch.css";

const number = new Intl.NumberFormat("ja-JP");

export function MatchControls({
  state,
  canBet,
  send,
}: {
  state: RouletteViewSnapshot;
  canBet: boolean;
  send(command: RouletteCommand): boolean;
}) {
  const { room, deathmatch: match, owner, role, round } = state;
  if (!room || !role || !match) return null;
  const player = match.players[owner];
  if (!player) return null;
  const roster = Object.entries(match.players) as [ChipOwner, NonNullable<typeof player>][];
  const shortfall = Math.max(0, requiredStake(match, owner) - player.stake);
  const result =
    match.result &&
    (match.result.kind === "draw" && match.result.winners.includes(owner)
      ? "引き分け"
      : match.result.winners.includes(owner)
        ? "勝利"
        : "敗北");

  const ranked = Boolean(match.competition);
  const modeName = getGameMode(room.settings.mode).name;
  return (
    <aside
      className={ranked ? "match-controls ranked-controls" : "match-controls"}
      aria-label={modeName + "の進行"}
    >
      <h2>{modeName}</h2>
      <div className="match-status">
        <b>ラウンド {match.roundNumber}</b>
        {match.endsAt !== null && <MatchCountdown key={match.endsAt} endsAt={match.endsAt} />}
      </div>
      {result && (
        <p className="match-result" role="status">
          {result} ·{" "}
          {match.result?.winners
            .map((winner) => playerLabel(winner, match.npcs?.[winner]))
            .join(" / ")}
        </p>
      )}
      {player.eliminated && !result && <p role="status">脱落 · 観戦中</p>}
      {round.phase === "closed" && roster.some(([, entry]) => entry.autoBet > 0) && (
        <p role="status">不足分を自動BETしました</p>
      )}
      <dl>
        <dt>最低BET</dt>
        <dd>{number.format(match.minimumBet)}</dd>
        {!ranked && !result && (
          <>
            <dt>次の最低BET</dt>
            <dd>{number.format(match.nextMinimumBet)}</dd>
          </>
        )}
        <dt>保有資産</dt>
        <dd>{number.format(player.assets)}</dd>
        <dt>今回のBET</dt>
        <dd>{number.format(player.stake)}</dd>
        {match.endsAt !== null && !player.eliminated && (
          <>
            <dt>不足額</dt>
            <dd>{number.format(shortfall)}</dd>
          </>
        )}
      </dl>
      <p>
        生存 {roster.filter(([, entry]) => !entry.eliminated).length} / {roster.length}
      </p>
      <ul>
        {roster.map(([seat, entry]) => (
          <li key={seat}>
            <i style={{ background: CHIP_OWNERS[seat].color }} />
            <span>
              {playerLabel(seat, match.npcs?.[seat])}
              {seat === owner ? "（自分）" : ""}
            </span>
            <span>{entry.eliminated ? "脱落" : entry.confirmed ? "確定済み" : "未確定"}</span>
          </li>
        ))}
      </ul>
      {match.endsAt !== null && !player.eliminated && (
        <>
          <button
            className="match-confirm"
            type="button"
            disabled={!canBet || shortfall > 0}
            onClick={() => send({ type: "confirmBet" })}
          >
            {player.confirmed ? "BET確定済み" : shortfall > 0 ? "最低BET未達成" : "BETを確定"}
          </button>
        </>
      )}
    </aside>
  );
}
