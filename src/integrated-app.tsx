import { useEffect, useRef, useState } from 'react';
import { addBetChip, undoBetChip, type PlacedBetChip } from './board-bets.ts';
import { CHIP_OWNERS, type ChipOwner } from './chip-model.ts';
import type { RouletteBet } from './board-model.ts';
import { IntegratedTableScene, type TableFocus } from './integrated-scene.ts';
import { ResultReveal, unlockResultAudio } from './result-reveal.tsx';

export function IntegratedTableDemo() {
  const host = useRef<HTMLDivElement>(null), scene = useRef<IntegratedTableScene | null>(null);
  const pointer = useRef<{ id: number; owner: ChipOwner } | null>(null);
  const revealActive = useRef(false);
  const [bets, setBets] = useState<readonly PlacedBetChip[]>([]), [focus, setFocus] = useState<TableFocus>('table');
  const [owner, setOwner] = useState<ChipOwner>('red'), [open, setOpen] = useState(true), [hover, setHover] = useState<RouletteBet | null>(null), [debugOverlay, setDebugOverlay] = useState(false);
  const [status, setStatus] = useState('読込中'), [result, setResult] = useState<number | null>(null), [metrics, setMetrics] = useState({ cssWidth: 0, cssHeight: 0, pixelWidth: 0, pixelHeight: 0, dpr: 0, calls: 0, triangles: 0, fps: 0 });
  const [reveal, setReveal] = useState<number | null>(null), lastResult = useRef<number | null>(null);
  const debug = import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1';
  useEffect(() => {
    if (!host.current) return;
    const instance = new IntegratedTableScene(host.current, (snapshot) => { setStatus(snapshot.state); setResult(snapshot.result); if (snapshot.state === '結果' && snapshot.result !== null && lastResult.current !== snapshot.result) { lastResult.current = snapshot.result; revealActive.current = true; if (pointer.current) { if (host.current?.hasPointerCapture(pointer.current.id)) host.current.releasePointerCapture(pointer.current.id); pointer.current = null; instance.cancelBoardDrag(); } setReveal(snapshot.result); setFocus('result'); instance.setCameraFocus('result'); } if (snapshot.result === null) lastResult.current = null; }, setHover); scene.current = instance;
    const resize = () => { if (debug) setMetrics(instance.getMetrics()); }; window.addEventListener('resize', resize); const timer = debug ? window.setInterval(resize, 500) : 0;
    return () => { if (timer) clearInterval(timer); window.removeEventListener('resize', resize); instance.dispose(); scene.current = null; };
  }, []);
  useEffect(() => { scene.current?.setBets(bets); }, [bets]);
  useEffect(() => { scene.current?.setPreviewOwner(owner); }, [owner]);
  useEffect(() => {
    const move = (e: PointerEvent) => { const active = pointer.current; if (!active || active.id !== e.pointerId) return; if (revealActive.current) { pointer.current = null; scene.current?.cancelBoardDrag(); return; } if (!isUiAt(e.clientX, e.clientY)) scene.current?.previewBoardAt(e.clientX, e.clientY); else scene.current?.previewBoardAt(-10000, -10000); };
    const up = (e: PointerEvent) => { const active = pointer.current; if (!active || active.id !== e.pointerId) return; pointer.current = null; if (revealActive.current) { scene.current?.cancelBoardDrag(); return; } const bet = scene.current?.dropBoardAt(e.clientX, e.clientY, open && !isUiAt(e.clientX, e.clientY)); if (bet) setBets((items) => addBetChip(items, { playerId: active.owner, betId: bet.id, chipId: `table-chip-${crypto.randomUUID()}`, amount: 1 }, open)); };
    const cancel = (e: PointerEvent) => { if (pointer.current?.id !== e.pointerId) return; pointer.current = null; scene.current?.cancelBoardDrag(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && pointer.current) { pointer.current = null; scene.current?.cancelBoardDrag(); } };
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', cancel, true); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', cancel, true); window.removeEventListener('keydown', key); };
  }, [open]);
  const chooseFocus = (next: TableFocus) => { setFocus(next); scene.current?.setCameraFocus(next); };
  const startTrayDrag = (e: React.PointerEvent<HTMLDivElement>) => { if (revealActive.current) return; const picked = scene.current?.pickTray(e.clientX, e.clientY); if (!picked || !e.isPrimary || e.button !== 0) return; e.preventDefault(); setOwner(picked); pointer.current = { id: e.pointerId, owner: picked }; scene.current?.beginBoardDrag(picked); e.currentTarget.setPointerCapture(e.pointerId); };
  return <main className="integrated-demo">
    <div className="integrated-game-layer" inert={reveal !== null}>
    <div className="integrated-scene" ref={host} aria-label="ルーレットテーブル統合3Dシーン" onPointerDown={startTrayDrag} />
    <div className="integrated-shade" />
    <header className="integrated-topbar"><div className="brand"><span className="brand-mark">✦</span><span>MAISON <i>DU</i> JEU</span></div><span className="integrated-tag"><i className="live-dot" /> EUROPEAN ROULETTE · LIVE TABLE</span><span className="integrated-size">2.82 × 1.48 m</span></header>
    <section className="integrated-title"><div className="eyebrow">THE TABLE OF FORTUNE</div><h1>ルーレットテーブル</h1><span>{status}{result !== null ? ` · ${result}` : ''}</span></section>
    <nav className="integrated-focus" aria-label="カメラ視点">{([['table','卓全体'],['wheel','ホイール'],['board','ベット盤'],['result','結果']] as const).map(([key,label]) => <button key={key} className={focus === key ? 'active' : ''} onClick={() => chooseFocus(key)}>{label}</button>)}<button onClick={() => void scene.current?.toggleFullscreen()}>全画面</button></nav>
    <section className="integrated-controls">
      <div className="integrated-hint">プレイヤー側トレイのチップを盤面へドラッグ</div>
      <div className="integrated-colors"><i style={{ '--chip-color': CHIP_OWNERS[owner].color } as React.CSSProperties} />{CHIP_OWNERS[owner].name} · トレイから選択</div>
      <div className="integrated-bet">{hover ? <><b>{hover.label}</b><span>{hover.numbers.length} numbers · {hover.multiplier}:1</span></> : <><b>盤面を選択</b><span>ベット内容がここに表示されます</span></>}</div>
      <div className="integrated-actions"><button onClick={() => setOpen((value) => !value)} className={open ? '' : 'locked'}>{open ? '受付中' : '受付停止'}</button><button onClick={() => { unlockResultAudio(); scene.current?.spin(); }}>回転</button><button onClick={() => scene.current?.reset()}>リセット</button><button disabled={!bets.length} onClick={() => setBets((items) => undoBetChip(items))}>1枚取消 · {bets.length}</button></div>
    </section>
    {debug && <aside className="dev-panel integrated-debug"><div className="dev-title"><span className="dev-dot" /> INTEGRATED LAB · DEV</div><div className="dev-readout"><span>CSS / px / DPR</span><b>{metrics.cssWidth}×{metrics.cssHeight} / {metrics.pixelWidth}×{metrics.pixelHeight} / {metrics.dpr}</b></div><div className="dev-readout"><span>draw calls / triangles / FPS</span><b>{metrics.calls} / {metrics.triangles} / {metrics.fps}</b></div><div className="dev-readout"><span>committed chips</span><b>{bets.length}</b></div><div className="dev-readout"><span>wheel / result</span><b>{status} / {result ?? '—'}</b></div><label className="dev-readout"><span>bet overlay</span><input type="checkbox" checked={debugOverlay} onChange={(e) => { setDebugOverlay(e.target.checked); scene.current?.setBoardDebug(e.target.checked); }} /></label><button onClick={() => scene.current?.captureImage()}>描画を保存</button></aside>}
    </div>
    {reveal !== null && <ResultReveal number={reveal} onFadeStart={() => { setFocus('table'); scene.current?.setCameraFocus('table'); }} onComplete={() => { revealActive.current = false; setReveal(null); }} onStop={() => { revealActive.current = false; setReveal(null); setFocus('table'); scene.current?.setCameraFocus('table'); }} />}
  </main>;
}
function isUiAt(x: number, y: number) { return !!document.elementFromPoint(x, y)?.closest('.integrated-topbar,.integrated-title,.integrated-focus,.integrated-controls,.integrated-debug'); }
