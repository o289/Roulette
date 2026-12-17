import { useState } from 'react';
import { CASINO_GAMES, type CasinoGameId } from '../../../shared/casino-games.ts';
import { isNpcPreference, npcLabel, npcPersonalityLabel, NPC_PERSONALITIES } from '../../../shared/game-modes/npc.ts';
import { CHIP_OWNERS } from '../../game/state/chip-model.ts';
import { playerLabel } from '../../game/presentation/deathmatch/elimination.tsx';
import { IntegratedTableDemo, type WaitingTableProps } from '../../game/GameView.tsx';
import { GameSettingsDialog } from '../../game/presentation/game-settings.tsx';
import type { EnteredRoom } from '../../network/room-client.ts';
import '../../styles/room.css';

export function Room({ entry, onLeave }: { entry: EnteredRoom; onLeave(): void }) {
  const [settingsOpenedAt, setSettingsOpenedAt] = useState<number>();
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

  function waitingView({ state, pending, start, saveSettings, send }: WaitingTableProps) {
    if (!state.room || !state.role) return null;
    const host = state.role === 'host';
    if (state.floor?.phase !== 'game') return <section className="casino-floor" aria-label="ゲーム選択ロビー">
      <h1>CASINO FLOOR</h1>
      <p>{state.floor?.status === 'failed' ? '入室に失敗しました。もう一度お試しください' : 'ゲームを選択してください'}</p>
      <div className="casino-game-grid">
        {CASINO_GAMES.map((game) => <article key={game.id} data-side={game.placement.side} data-order={game.placement.order}>
          <h2>{game.name}</h2>
          <span>{game.enterable ? 'PLAYABLE' : 'COMING SOON'}</span>
          <button type="button" disabled={!host || !game.enterable || pending || state.floor?.phase === 'transitioning'}
            onClick={() => send({ type: 'enterGame', gameId: game.id as CasinoGameId,
              transitionId: (state.floor?.transitionId ?? 0) + 1 })}>詳細・入室</button>
        </article>)}
      </div>
      <button type="button" onClick={copyInvite}>部屋に招待</button>
      <button type="button" onClick={() => setLeaveError(!entry.connection.leave())}>退出</button>
      {inviteStatus === 'copied' && <p role="status">招待URLをコピーしました</p>}
      {inviteStatus === 'manual' && <input aria-label="招待URL" value={inviteUrl.href} readOnly onFocus={(event) => event.currentTarget.select()} />}
      {leaveError && <span role="alert">再接続してから退出してください</span>}
    </section>;
    const count = state.players?.length ?? 0;
    const settingsOpen = settingsOpenedAt === state.round.id;
    const manageNpc = host && state.room.settings.mode !== 'practice';
    const minimumPlayers = state.room.settings.mode === 'bluff' ? 3 : 2;
    const canStart = !settingsOpen && !pending && count >= minimumPlayers;

    return <>
      <aside className="room-waiting" aria-label="ゲーム開始待機">
        <p role="status">
          {host ? (count < minimumPlayers ? `ゲーム開始には${minimumPlayers}人以上が必要です` : 'ゲームを開始できます') : 'ホストのゲーム開始を待っています'}
        </p>
        <section aria-labelledby="room-participants">
          <h2 id="room-participants">参加者 {count} / 6</h2>
          <ul className="room-participants">
            {state.players?.map((owner) => {
              const npc = state.npcs?.[owner];
              return <li key={owner}>
                <span><i style={{ background: CHIP_OWNERS[owner].color }} />{playerLabel(owner, npc, false)}
                  {owner === state.owner && '（自分）'}</span>
                {npc && (manageNpc ? <>
                  <select aria-label={npcLabel(npc) + ' の性格'} value={npc.preference} disabled={pending || settingsOpen}
                    onChange={(event) => {
                      const preference = event.currentTarget.value;
                      if (isNpcPreference(preference)) send({ type: 'configureNpc', owner, preference });
                    }}>
                    <option value="random">ランダム</option>
                    {Object.entries(NPC_PERSONALITIES).map(([value, label]) =>
                      <option key={value} value={value}>{label}</option>)}
                  </select>
                  <button type="button" aria-label={npcLabel(npc) + ' を削除'} disabled={pending || settingsOpen}
                    onClick={() => send({ type: 'removeNpc', owner })}>削除</button>
                </> : <span>{npcPersonalityLabel(npc)}</span>)}
              </li>;
            })}
          </ul>
          {manageNpc && <button type="button" className="room-add-npc" disabled={pending || settingsOpen || count >= 6}
            onClick={() => send({ type: 'addNpc' })}>NPCを追加</button>}
        </section>
        <div className="room-waiting-actions">
          <button type="button" onClick={() => setSettingsOpenedAt(state.round.id)} disabled={pending}>
            {host ? 'ゲームルール設定' : 'ゲームルール確認'}
          </button>
          {host && <button type="button" disabled={!canStart} onClick={() => { if (canStart) start(); }}>
            ゲーム開始
          </button>}
          <button type="button" onClick={copyInvite}>部屋に招待</button>
          <button type="button" disabled={!host || pending || !state.floor} onClick={() => state.floor && send({ type: 'returnToFloor', transitionId: state.floor.transitionId })}>ゲーム選択へ戻る</button>
          <button type="button" onClick={() => setLeaveError(!entry.connection.leave())}>退出</button>
          {leaveError && <span role="alert">再接続してから退出してください</span>}
        </div>
        <div className="room-invite-status" role="status">
          {inviteStatus === 'copied' && '招待URLをコピーしました'}
          {inviteStatus === 'manual' && '招待URLを手動でコピーしてください'}
        </div>
        {inviteStatus === 'manual' && <input aria-label="招待URL" value={inviteUrl.href} readOnly
          onFocus={(event) => event.currentTarget.select()} />}
      </aside>
      <GameSettingsDialog open={settingsOpen} room={state.room} role={state.role}
        onDismiss={() => setSettingsOpenedAt(undefined)} onConfirm={saveSettings} />
    </>;
  }

  return <IntegratedTableDemo online entry={entry} renderWaiting={waitingView} onLeave={onLeave} />;
}
