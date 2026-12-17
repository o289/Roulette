import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CASINO_GAMES, type CasinoGameId } from '../../../shared/casino-games.ts';
import { DEFAULT_GAME_SETTINGS } from '../../../shared/game-modes/settings.ts';
import { CHIP_OWNERS, type ChipOwner } from '../../game/state/chip-model.ts';
import type { RoomCommand, RoomSnapshot } from '../../../shared/protocol.ts';
import type { FloorCardLayout } from './casino-floor-scene.ts';
import { CasinoFloorScene } from './casino-floor-scene.ts';
import '../../styles/casino-floor.css';

export function CasinoFloorView({ state, pending, sceneReady, sceneFailure, send, roomId, host, onInvite, onLeave, leaveError, inviteStatus, inviteUrl, returnFrom }: {
  state: RoomSnapshot; pending: boolean; sceneReady: boolean; sceneFailure: boolean; send(command: RoomCommand): boolean;
  roomId: string; host: boolean; onInvite(): void; onLeave(): void; leaveError: boolean;
  inviteStatus?: 'copied' | 'manual'; inviteUrl: string; returnFrom?: CasinoGameId;
}) {
  const hostElement = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [layout, setLayout] = useState<FloorCardLayout>();
  const [hovered, setHovered] = useState<CasinoGameId>();
  const [dialog, setDialog] = useState<CasinoGameId | 'room' | null>(null);
  const [zoomReady, setZoomReady] = useState(false);
  const sceneRef = useRef<CasinoFloorScene | null>(null);
  const floor = state.floor;

  useEffect(() => {
    const hostNode = hostElement.current;
    if (!hostNode) return;
    const scene = new CasinoFloorScene(hostNode, setLayout);
    sceneRef.current = scene;
    if (returnFrom) void scene.zoomTo(returnFrom, 1).then(() => scene.zoomTo(undefined, 550));
    return () => { scene.dispose(); if (sceneRef.current === scene) sceneRef.current = null; };
  }, []);

  useEffect(() => {
    if (floor?.phase !== 'transitioning' || !floor.targetGameId) { setZoomReady(false); return; }
    let active = true;
    void sceneRef.current?.zoomTo(floor.targetGameId, 550).then(() => { if (active) setZoomReady(true); });
    return () => { active = false; };
  }, [floor?.phase, floor?.transitionId, floor?.targetGameId]);

  useEffect(() => {
    if (floor?.phase !== 'transitioning' || !zoomReady || (!sceneReady && !sceneFailure)) return;
    send({ type: sceneFailure ? 'gameFailed' : 'gameReady', transitionId: floor.transitionId });
  }, [floor, zoomReady, sceneReady, sceneFailure, send]);

  useEffect(() => {
    if (!dialog) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = document.querySelector<HTMLElement>('.casino-modal[aria-modal="true"]');
    const focusable = () => [...(container?.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled)') ?? [])];
    focusable()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setDialog(null); return; }
      if (event.key !== 'Tab') return;
      const items = focusable(); if (!items.length) return;
      const first = items[0], last = items.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('keydown', keydown); previousFocus.current?.focus(); };
  }, [dialog]);

  const currentGame = floor?.targetGameId ? CASINO_GAMES.find((game) => game.id === floor.targetGameId) : undefined;
  const pendingFloor = floor?.phase === 'transitioning';

  return <div className="casino-floor-view">
    <div ref={hostElement} className="casino-floor-canvas" aria-label="カジノフロア3Dマップ" />
    {layout && CASINO_GAMES.map((game) => {
      const bounds = layout[game.id];
      const style = { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height } as CSSProperties;
      return <button key={game.id} className={`casino-floor-card${hovered === game.id ? ' is-hovered' : ''}${game.enterable ? '' : ' is-locked'}`}
        style={style} onMouseEnter={() => { setHovered(game.id); sceneRef.current?.setHovered(game.id); }}
        onMouseLeave={() => { setHovered(undefined); sceneRef.current?.setHovered(undefined); }}
        onFocus={() => { setHovered(game.id); sceneRef.current?.setHovered(game.id); }}
        onBlur={() => { setHovered(undefined); sceneRef.current?.setHovered(undefined); }}
        disabled={pendingFloor} onClick={() => setDialog(game.id)}>
        <strong>{game.name}</strong><span>{game.enterable ? 'PLAYABLE' : '🔒 COMING SOON'}</span>
      </button>;
    })}
    <nav className="casino-floor-toolbar" aria-label="ルーム操作">
      <button onClick={() => setDialog('room')}>ルーム</button><button onClick={onLeave}>退出</button>
    </nav>
    {leaveError && <p role="alert" className="casino-floor-alert">再接続してから退出してください</p>}
    {pendingFloor && <div className="casino-floor-loading" role="status">
      <strong>{currentGame?.name ?? 'ROULETTE'}</strong><span>入室準備中</span><i />
    </div>}
    {floor?.status === 'failed' && <div className="casino-floor-loading" role="alert">
      <strong>{currentGame?.name ?? 'ROULETTE'}</strong><span>読み込みに失敗しました。対象エリアを選んで再試行してください</span>
    </div>}
    {dialog && <div className="casino-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
      <section className="casino-modal" role="dialog" aria-modal="true" aria-labelledby="casino-modal-title">
        {dialog === 'room' ? <>
          <h2 id="casino-modal-title">ルーム情報</h2>
          <dl><dt>ルームID</dt><dd>{roomId}</dd><dt>参加人数</dt><dd>{state.players?.length ?? 0} / 6</dd></dl>
          <ul>{state.players?.map((owner: ChipOwner) => <li key={owner}><i style={{ background: CHIP_OWNERS[owner].color }} />{CHIP_OWNERS[owner].name}{owner === state.owner && '（自分）'}{owner === state.owner && state.role === 'host' && ' · HOST'}</li>)}</ul>
          <button onClick={onInvite}>招待リンクをコピー</button>
          {inviteStatus === 'copied' && <p role="status">招待URLをコピーしました</p>}
          {inviteStatus === 'manual' && <input aria-label="招待URL" value={inviteUrl} readOnly onFocus={(event) => event.currentTarget.select()} />}
        </> : <>
          <h2 id="casino-modal-title">{CASINO_GAMES.find((game) => game.id === dialog)?.name}</h2>
          <p>{dialog === 'roulette' ? 'ルーレットをプレイできます。ジュエリー方式とJEWEL RACEを含みます。' : 'このゲームは近日公開予定です。'}</p>
          {host && dialog === 'roulette' && <button disabled={pending || pendingFloor} onClick={() => {
            const transitionId = (floor?.transitionId ?? 0) + 1;
            if (send({ type: 'enterGame', gameId: dialog, transitionId })) setDialog(null);
          }}>入室する</button>}
        </>}
        <button autoFocus onClick={() => setDialog(null)}>閉じる</button>
      </section>
    </div>}
  </div>;
}

export function CasinoFloorDemo() {
  const state = {
    round: { id: 1, phase: 'open' }, wheel: null, settlement: null, bets: [], owner: 'red', held: {},
    floor: { phase: 'floor', transitionId: 0, targetGameId: null, status: 'idle', required: [], ready: [] },
    room: { phase: 'waiting', settings: DEFAULT_GAME_SETTINGS }, players: ['red', 'blue'], role: 'host',
  } as unknown as RoomSnapshot;
  return <CasinoFloorView state={state} pending={false} sceneReady={false} sceneFailure={false} send={() => false}
    roomId="DEMO42" host onInvite={() => {}} onLeave={() => {}} leaveError={false} inviteUrl="https://example.invalid/?room=DEMO42" />;
}
