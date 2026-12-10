import { useState } from 'react';
import { IntegratedTableDemo, type WaitingTableProps } from '../../game/GameView.tsx';
import { GameSettingsDialog } from '../../game/presentation/game-settings.tsx';
import type { EnteredRoom } from '../../network/room-client.ts';
import '../../styles/room.css';

export function Room({ entry, onLeave }: { entry: EnteredRoom; onLeave(): void }) {
  const [settingsOpen, setSettingsOpen] = useState(true);

  function waitingView({ state, pending, start, saveSettings }: WaitingTableProps) {
    if (!state.room || !state.role) return null;
    const host = state.role === 'host';
    const count = state.players?.length ?? 0;
    const canStart = !settingsOpen && !pending && count >= 2;

    return <>
      <aside className="room-waiting" aria-label="ゲーム開始待機">
        <p role="status">
          {host ? (count < 2 ? 'ゲーム開始には2人以上が必要です' : 'ゲームを開始できます') : 'ホストのゲーム開始を待っています'}
        </p>
        <p>参加者 {count} / 6</p>
        <button type="button" onClick={() => setSettingsOpen(true)} disabled={pending}>
          {host ? 'ゲームルール設定' : 'ゲームルール確認'}
        </button>
        {host && <button type="button" disabled={!canStart} onClick={() => { if (canStart) start(); }}>
          {pending && !settingsOpen ? '開始中…' : 'ゲーム開始'}
        </button>}
      </aside>
      <GameSettingsDialog open={settingsOpen} room={state.room} role={state.role}
        onDismiss={() => setSettingsOpen(false)} onConfirm={saveSettings} />
    </>;
  }

  return <IntegratedTableDemo online entry={entry} renderWaiting={waitingView} onLeave={onLeave} />;
}
