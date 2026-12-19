import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isRoomId } from '../../../shared/protocol.ts';
import { NPC_PERSONALITIES, type NpcPreference } from '../../../shared/game-modes/npc.ts';
import {
  SPLENDER_PRESETS,
  type SplenderCommand, type SplenderPhase, type SplenderPublicState, type SplenderReply,
} from '../../../shared/splender-roulette.ts';
import { connectSplenderSession, createSplenderSession } from '../../network/splender-client.ts';
import '../../styles/splender-table-demo.css';
import '../../styles/splender-game.css';
import { SplenderPlayTable, type Frame } from './splender-play-table.tsx';

const labels = {
  waiting: '参加待ち', betting: 'BET受付', locked: 'BET確定', spinning: 'ルーレット回転',
  result: '結果発表', payout: '配当', choosing: 'アクション選択', takingGems: '宝石獲得',
  buying: 'カード購入', reserving: 'カード予約', upgrading: '割引強化',
  choosingNoble: '貴族を選択', takingNoble: '貴族獲得', betweenRounds: '次のラウンドへ',
  finished: '試合終了', invalid: '無効試合',
} satisfies Record<SplenderPhase, string>;

type Session = { id: string; token: string | null; name: string };
type Connection = ReturnType<typeof connectSplenderSession>;
const ERROR_LABELS = { not_found: '部屋が見つかりません。', full: '空いている席がありません。',
  rejected: '現在の進行や資産では操作できません。', disconnected: '再接続しています。' };

export default function SplenderGame({ invitedRoom }: { invitedRoom: string | null }) {
  const [session, setSession] = useState<Session | null>(invitedRoom && isRoomId(invitedRoom)
    ? { id: invitedRoom, token: null, name: '' } : null);
  const [state, setState] = useState<SplenderPublicState | null>(null);
  const [message, setMessage] = useState('');
  const [connecting, setConnecting] = useState(false);
  const frame = useRef<Frame | null>(null);
  const incoming = useRef<(frame: Frame) => void>(() => {});
  const live = useRef<Connection | null>(null);

  function clearSession() {
    const url = new URL(location.href);
    url.searchParams.delete('splenderRoom');
    history.replaceState(null, '', url);
    setSession(null);
    setState(null);
    frame.current = null;
  }

  useEffect(() => {
    if (!session) return;
    function receive(reply: SplenderReply) {
      if (reply.type === 'state') { setState(reply.state); setConnecting(false); }
      if (reply.type === 'wheel') {
        frame.current = { gameId: reply.gameId, round: reply.roundId, state: reply.frame };
        incoming.current(frame.current);
      }
      if (reply.type === 'error') {
        setConnecting(false);
        setMessage(ERROR_LABELS[reply.code]);
        if (reply.code === 'not_found' || reply.code === 'full') clearSession();
      }
      if (reply.type === 'left') clearSession();
    }
    const connection = connectSplenderSession(session.id, session.name, session.token, receive, () => {
      setConnecting(true);
      setMessage('再接続しています。');
    });
    live.current = connection;
    return () => { connection.close(); live.current = null; };
  }, [session]);

  function enter(id: string, name: string, token: string | null) {
    setMessage('');
    setConnecting(true);
    setSession({ id, token, name });
    const url = new URL(location.href);
    url.searchParams.set('game', 'splender');
    url.searchParams.set('splenderRoom', id);
    history.replaceState(null, '', url);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    setConnecting(true);
    try {
      const room = await createSplenderSession(AbortSignal.timeout(8000));
      enter(room.roomId, name, room.token);
    } catch {
      setMessage('部屋を作成できませんでした。');
      setConnecting(false);
    }
  }

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const id = String(fields.get('room') ?? '').trim().toUpperCase();
    if (isRoomId(id)) enter(id, String(fields.get('name') ?? '').trim(), null);
    else setMessage('部屋IDを確認してください。');
  }

  function send(command: SplenderCommand) {
    if (!state || !live.current?.send(command, state)) {
      setMessage('接続を確認してください。');
      return false;
    }
    setMessage('');
    return true;
  }

  if (!session) return <main className="splender-lobby">
    <a href="./">カジノの入口</a>
    <h1>SPLENDER ROULETTE</h1>
    <form onSubmit={create}><label>名前 <input name="name" autoComplete="nickname" maxLength={32} /></label>
      <button disabled={connecting}>部屋を作成</button></form>
    <form onSubmit={join}><label>名前 <input name="name" autoComplete="nickname" maxLength={32} /></label>
      <label>部屋ID <input name="room" autoComplete="off" maxLength={6} required /></label>
      <button disabled={connecting}>部屋に参加</button></form>
    {message && <p role="alert">{message}</p>}
  </main>;

  if (!state) return <main className="splender-lobby">
    <p role="status">{connecting ? '部屋に接続しています。' : message || '部屋を読み込んでいます。'}</p>
    <button type="button" onClick={clearSession}>戻る</button>
  </main>;

  if (state.phase === 'waiting') {
    const isHost = state.me === state.host;
    const settings = state.settings;
    const presetTitles = { initialCoins: '初期コイン', target: '目標勝利点', actions: '個人アクション時間', bets: 'BET受付時間' };
    const names = { initialCoins: 'initialCoins', target: 'target', actions: 'actionSeconds', bets: 'betSeconds' } as const;
    const npcMax = 6 - state.players.length;
    function setNpc(index: number, preference: NpcPreference) {
      send({ type: 'settings', settings: { ...settings, npcPreferences: settings.npcPreferences.map((value, slot) => slot === index ? preference : value) } });
    }
    return <main className="splender-lobby">
      <h1>SPLENDER ROULETTE</h1>
      <p>部屋ID {session.id} <button type="button" onClick={() => void navigator.clipboard.writeText(location.href).catch(() => setMessage('招待リンクをコピーできませんでした。'))}>招待リンクをコピー</button></p>
      <ul>{state.players.map((seat) => <li key={seat.id}>{seat.name}{seat.id === state.host && '（ホスト）'}</li>)}</ul>
      <fieldset disabled={!isHost || connecting}>
        <legend>対戦設定</legend>
        {(Object.keys(SPLENDER_PRESETS) as Array<keyof typeof SPLENDER_PRESETS>).map((field) => <label key={field}>
          {presetTitles[field]}
          <select value={settings[names[field]]} onChange={(event) => send({ type: 'settings', settings: { ...settings, [names[field]]: Number(event.target.value) } })}>
            {SPLENDER_PRESETS[field].map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>)}
        <label>NPC人数 <select value={settings.npcPreferences.length} onChange={(event) => send({
          type: 'settings', settings: { ...settings, npcPreferences: Array.from({ length: Number(event.target.value) },
            (_, index) => settings.npcPreferences[index] ?? 'balanced') },
        })}>{Array.from({ length: npcMax + 1 }, (_, n) => <option key={n}>{n}</option>)}</select></label>
        {settings.npcPreferences.map((preference, index) => <label key={index}>NPC {index + 1}の性格
          <select value={preference} onChange={(event) => setNpc(index, event.target.value as NpcPreference)}>
            {Object.entries(NPC_PERSONALITIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            <option value="random">ランダム</option>
          </select>
        </label>)}
      </fieldset>
      {message && <p role="alert">{message}</p>}
      {isHost && <button type="button" disabled={connecting || state.players.length + settings.npcPreferences.length < 2}
        onClick={() => send({ type: 'start' })}>対戦を開始</button>}
      <button type="button" onClick={() => send({ type: 'leave' })}>退出</button>
    </main>;
  }

  return <SplenderPlayTable key={state.gameId} state={state} frame={frame} incoming={incoming} send={send}
    connecting={connecting} feedback={message} phaseLabel={labels[state.phase]} />;
}
