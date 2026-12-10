import { useState } from 'react';
import { IntegratedTableDemo, type WaitingTableProps } from '../../game/GameView.tsx';
import { GameSettingsDialog } from '../../game/presentation/game-settings.tsx';
import type { EnteredRoom } from '../../network/room-client.ts';
import '../../styles/room.css';

export function Room({ entry, onLeave }: { entry: EnteredRoom; onLeave(): void }) {
  const [settingsClosedAt, setSettingsClosedAt] = useState<number>();
  const [leaveError, setLeaveError] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<'copied' | 'manual'>();
  const inviteUrl = new URL('/', window.location.origin);
  inviteUrl.searchParams.set('room', entry.roomId);

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl.href);
      setInviteStatus('copied');
    } catch {
      setInviteStatus('manual');
    }
  }

  const leaveButton = <>
    <button type="button" onClick={() => setLeaveError(!entry.connection.leave())}>退出</button>
    {leaveError && <span role="alert">再接続してから退出してください</span>}
  </>;

  function waitingView({ state, pending, start, saveSettings }: WaitingTableProps) {
    if (!state.room || !state.role) return null;
    const host = state.role === 'host';
    const count = state.players?.length ?? 0;
    const settingsOpen = settingsClosedAt !== state.round.id;
    const canStart = !settingsOpen && !pending && count >= 2;

    return <>
      <aside className="room-waiting" aria-label="ゲーム開始待機">
        <p role="status">
          {host ? (count < 2 ? 'ゲーム開始には2人以上が必要です' : 'ゲームを開始できます') : 'ホストのゲーム開始を待っています'}
        </p>
        <p>参加者 {count} / 6</p>
        <div className="room-waiting-actions">
          <button type="button" onClick={() => setSettingsClosedAt(undefined)} disabled={pending}>
            {host ? 'ゲームルール設定' : 'ゲームルール確認'}
          </button>
          {host && <button type="button" disabled={!canStart} onClick={() => { if (canStart) start(); }}>
            {pending && !settingsOpen ? '開始中…' : 'ゲーム開始'}
          </button>}
          <button type="button" onClick={copyInvite}>部屋に招待</button>
          {leaveButton}
        </div>
        <div className="room-invite-status" role="status">
          {inviteStatus === 'copied' && '招待URLをコピーしました'}
          {inviteStatus === 'manual' && '招待URLを手動でコピーしてください'}
        </div>
        {inviteStatus === 'manual' && <input aria-label="招待URL" value={inviteUrl.href} readOnly
          onFocus={(event) => event.currentTarget.select()} />}
      </aside>
      <GameSettingsDialog open={settingsOpen} room={state.room} role={state.role}
        onDismiss={() => setSettingsClosedAt(state.round.id)} onConfirm={saveSettings} />
    </>;
  }

  return <IntegratedTableDemo online entry={entry} renderWaiting={waitingView} onLeave={onLeave}
    roomActions={<aside className="room-waiting room-playing-exit" aria-label="部屋から退出">{leaveButton}</aside>} />;
}
