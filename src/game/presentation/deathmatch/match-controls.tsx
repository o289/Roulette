import { useEffect, useState } from 'react';
import type { GameSettings } from '../../../../shared/game-modes/settings.ts';
import type { RoomCommand, RoomSnapshot } from '../../../../shared/protocol.ts';
import { CHIP_DENOMINATIONS, CHIP_OWNERS, CHIP_PLAYER_NUMBERS, type ChipDenomination, type ChipOwner } from '../../state/chip-model.ts';
import type { ChipCounts } from '../../state/player-chip-wallet.ts';
import { GameSettingsDialog } from '../game-settings.tsx';
import '../../../styles/deathmatch.css';

const number = new Intl.NumberFormat('ja-JP');

function Countdown({ endsAt }: { endsAt: number }) {
  const remaining = () => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(remaining()), 200);
    return () => window.clearInterval(timer);
  }, [endsAt]);
  return <span role="timer" aria-label="BET受付の残り時間">{seconds} 秒</span>;
}

function Exchange({ held, disabled, send }: { held: ChipCounts; disabled: boolean; send(command: RoomCommand): boolean }) {
  const [from, setFrom] = useState<ChipDenomination>(100);
  const [to, setTo] = useState<ChipDenomination>(10);
  const spent = Math.max(from, to) / from;
  const received = Math.max(from, to) / to;

  return <details className="match-exchange">
    <summary>コインを両替</summary>
    <form onSubmit={(event) => { event.preventDefault(); send({ type: 'exchange', from, to }); }}>
      <label>支払う額面<select value={from} onChange={(event) => setFrom(Number(event.target.value) as ChipDenomination)}>
        {CHIP_DENOMINATIONS.map((value) => <option key={value} value={value}>{number.format(value)}</option>)}
      </select></label>
      <label>受け取る額面<select value={to} onChange={(event) => setTo(Number(event.target.value) as ChipDenomination)}>
        {CHIP_DENOMINATIONS.map((value) => <option key={value} value={value}>{number.format(value)}</option>)}
      </select></label>
      <button type="submit" disabled={disabled || from === to || held[from] < spent}>
        {spent} 枚を {received} 枚に両替
      </button>
    </form>
  </details>;
}

export function MatchControls({ state, pending, canBet, send }: {
  state: RoomSnapshot;
  pending: boolean;
  canBet: boolean;
  send(command: RoomCommand): boolean;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState<GameSettings>();
  const { room, deathmatch: match, owner, role, held, round } = state;
  if (!room || !role) return null;
  const host = role === 'host';
  const connected = state.players?.length ?? 0;
  const canStart = host && !pending && connected >= 2;

  if (room.phase === 'waiting' || !match) {
    return <aside className="match-controls" aria-label="デスマッチの参加状況">
      <h2>DEATH MATCH</h2>
      <p>参加者 {connected} / 6</p>
      <button type="button" onClick={() => setSettingsOpen(true)}>ゲームルール設定</button>
      {host && <button type="button" disabled={!canStart} onClick={() => send({ type: 'startGame', settings: draft })}>ゲーム開始</button>}
      <GameSettingsDialog open={settingsOpen} role={role} room={host && draft ? { ...room, settings: draft } : room} onDismiss={() => setSettingsOpen(false)}
        onConfirm={async (settings) => { setDraft(settings); return true; }} />
    </aside>;
  }

  const player = match.players[owner];
  if (!player) return null;
  const roster = Object.entries(match.players) as [ChipOwner, NonNullable<typeof player>][];
  const shortfall = Math.max(0, match.minimumBet - player.stake);
  const result = match.result && (match.result.kind === 'draw' && match.result.winners.includes(owner)
    ? '引き分け' : match.result.winners.includes(owner) ? '勝利' : '敗北');

  return <aside className="match-controls" aria-label="デスマッチの進行">
    <h2>DEATH MATCH</h2>
    <div className="match-status">
      <b>ラウンド {match.roundNumber}</b>
      {match.endsAt !== null && <Countdown key={match.endsAt} endsAt={match.endsAt} />}
    </div>
    {result && <p className="match-result" role="status">{result} · {match.result?.winners.map((winner) => 'Player ' + CHIP_PLAYER_NUMBERS[winner]).join(' / ')}</p>}
    {player.eliminated && !result && <p role="status">脱落 · 観戦中</p>}
    {round.phase === 'closed' && roster.some(([, entry]) => entry.autoBet > 0) && <p role="status">不足分を自動BETしました</p>}
    <dl>
      <dt>最低BET</dt><dd>{number.format(match.minimumBet)}</dd>
      {!result && <><dt>次の最低BET</dt><dd>{number.format(match.nextMinimumBet)}</dd></>}
      <dt>保有資産</dt><dd>{number.format(player.assets)}</dd>
      <dt>今回のBET</dt><dd>{number.format(player.stake)}</dd>
      {match.endsAt !== null && !player.eliminated && <><dt>不足額</dt><dd>{number.format(shortfall)}</dd></>}
    </dl>
    <p>生存 {roster.filter(([, entry]) => !entry.eliminated).length} / {roster.length}</p>
    <ul>{roster.map(([seat, entry]) => <li key={seat}>
      <i style={{ background: CHIP_OWNERS[seat].color }} />
      <span>Player {CHIP_PLAYER_NUMBERS[seat]}{seat === owner ? '（自分）' : ''}</span>
      <span>{entry.eliminated ? '脱落' : entry.confirmed ? '確定済み' : '未確定'}</span>
    </li>)}</ul>
    {match.endsAt !== null && !player.eliminated && <>
      <button className="match-confirm" type="button" disabled={!canBet || shortfall > 0}
        onClick={() => send({ type: 'confirmBet' })}>
        {player.confirmed ? 'BET確定済み' : shortfall > 0 ? '最低BET未達成' : 'BETを確定'}
      </button>
      <Exchange held={held} disabled={!canBet} send={send} />
    </>}
    {result && host && <button type="button" disabled={!canStart} onClick={() => send({ type: 'startGame' })}>もう一度プレイ</button>}
  </aside>;
}
