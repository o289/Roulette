import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChipOwner } from '../state/chip-model.ts';
import type { SplenderCommand, SplenderPhase, SplenderPublicState, SplenderReply } from '../../../shared/splender-roulette.ts';
import { connectSplenderSession } from '../../network/splender-client.ts';
import { SplenderPlayTable, type Frame } from './splender-play-table.tsx';
import '../../styles/splender-game.css';

const PHASE_LABELS: Record<SplenderPhase, string> = {
  waiting: '参加待ち', betting: 'BET受付', locked: 'BET確定', spinning: 'ルーレット回転', result: '結果発表',
  payout: '配当', choosing: 'アクション選択', takingGems: '宝石獲得', buying: 'カード購入', reserving: 'カード予約',
  upgrading: '割引強化', choosingNoble: '貴族を選択', takingNoble: '貴族獲得', betweenRounds: '次のラウンドへ',
  finished: '試合終了', invalid: '無効試合',
};

export function SplenderRoomGame({ roomId, owner, host, token, onInvite, onLeave, onReturn, onSceneStatus }: {
  roomId: string; owner: ChipOwner; host: boolean; token?: string;
  onInvite(): void; onLeave(): void; onReturn(): void;
  onSceneStatus?: (status: 'ready' | 'error') => void;
}) {
  const [state, setState] = useState<SplenderPublicState | null>(null);
  const [feedback, setFeedback] = useState('');
  const [connecting, setConnecting] = useState(true);
  const frame = useRef<Frame | null>(null);
  const incoming = useRef<(frame: Frame) => void>(() => {});
  const connection = useRef<ReturnType<typeof connectSplenderSession> | null>(null);

  useEffect(() => {
    setState(null);
    setConnecting(true);
    if (!token) { setFeedback('共通ルームの参加情報を確認できません。再接続してください。'); setConnecting(false); return; }
    const live = connectSplenderSession(roomId, `プレイヤー ${owner}`, token, (reply: SplenderReply) => {
      if (reply.type === 'state') { setState(reply.state); setConnecting(false); setFeedback(''); }
      else if (reply.type === 'wheel') {
        frame.current = { gameId: reply.gameId, round: reply.roundId, state: reply.frame };
        incoming.current(frame.current);
      } else if (reply.type === 'error') {
        setFeedback(reply.code === 'not_found' ? 'ゲーム状態を準備できませんでした。共通ルームへ戻って再試行してください。'
          : reply.code === 'disconnected' ? '再接続しています。' : '共通ルームの参加者を確認できません。');
        setConnecting(reply.code === 'disconnected');
      }
    }, () => { setConnecting(true); setFeedback('再接続しています。'); });
    connection.current = live;
    return () => { connection.current = null; live.close(); };
  }, [roomId, owner, token]);

  const send = useCallback((command: SplenderCommand) => {
    if (!state || !connection.current?.send(command, state)) {
      setFeedback('ゲームサーバーへ接続しています。');
      return false;
    }
    setFeedback('');
    return true;
  }, [state]);

  if (!state) return <main className="splender-live splender-connecting" role="status">
    <p>{connecting ? 'SPLENDER ROULETTEを準備しています。' : feedback}</p>
    <nav className="splender-room-actions" aria-label="共通ルーム操作">
      <button type="button" onClick={onInvite}>部屋に招待</button><button type="button" onClick={onLeave}>退出</button>
      {host && <button type="button" onClick={onReturn}>ゲーム選択へ戻る</button>}
    </nav>
  </main>;

  return <SplenderPlayTable key={state.gameId} state={state} frame={frame} incoming={incoming}
    send={(command) => send(command)} connecting={connecting} feedback={feedback} phaseLabel={PHASE_LABELS[state.phase]}
    onInvite={onInvite} onLeave={onLeave} onReturn={onReturn} onSceneStatus={onSceneStatus}
    returnAllowed={host && (state.phase === 'waiting' || state.phase === 'finished' || state.phase === 'invalid')} />;
}
