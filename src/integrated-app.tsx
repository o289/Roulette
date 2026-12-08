import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addBetBatch, undoBetChip, type PlacedBetChip } from './board-bets.ts';
import { CHIP_OWNERS, CHIP_PLAYER_NUMBERS, type ChipDenomination, type ChipOwner } from './chip-model.ts';
import type { RouletteBet } from './board-model.ts';
import { IntegratedTableScene, type TableFocus } from './integrated-scene.ts';
import { ResultReveal, unlockResultAudio } from './result-reveal.tsx';
import { NoMoreBets, unlockBetCloseAudio } from './no-more-bets.tsx';
import { BetAmountControls } from './bet-amount-controls.tsx';
import { BetStackTooltip, type BetStackHover } from './bet-stack-tooltip.tsx';
import type { SettlementStage } from './chip-settlement-scene.ts';

type BetPhase = 'open' | 'focusing' | 'presenting' | 'closed';
const SETTLEMENT_STATUS = { collect: 'コイン回収中', pay: '配当中', return: 'コイン返却中' } as const;

export function IntegratedTableDemo({ backgroundDebug = false }: { backgroundDebug?: boolean } = {}) {
  const host = useRef<HTMLDivElement>(null), scene = useRef<IntegratedTableScene | null>(null);
  const pointer = useRef<{ id: number; owner: ChipOwner; target: HTMLElement; denominations: readonly ChipDenomination[] } | null>(null);
  const [selection, setSelection] = useState<readonly ChipDenomination[]>([]);
  const [dragging, setDragging] = useState(false);
  const [chipHover, setChipHover] = useState<BetStackHover | null>(null);
  const cancelPendingDrag = useCallback(() => {
    const active = pointer.current;
    if (!active) return;
    pointer.current = null;
    if (active.target.hasPointerCapture(active.id)) active.target.releasePointerCapture(active.id);
    setDragging(false);
    scene.current?.cancelBoardDrag();
  }, []);
  const revealActive = useRef(false);
  const settlementActive = useRef(false);
  const [settling, setSettling] = useState(false);
  const [settlementStatus, setSettlementStatus] = useState('');
  const [settlementError, setSettlementError] = useState('');
  const phase = useRef<BetPhase>('open');
  const spinAfterClose = useRef(false);
  const betCloseAudio = useRef<AudioContext | null>(null);
  const [betPhase, setBetPhase] = useState<BetPhase>('open');
  const open = betPhase === 'open';
  const closing = betPhase === 'focusing' || betPhase === 'presenting';
  const changeBetPhase = useCallback((next: BetPhase) => { phase.current = next; setBetPhase(next); }, []);
  const [bets, setBets] = useState<readonly PlacedBetChip[]>([]), [focus, setFocus] = useState<TableFocus>('table');
  const hoveredBetId = chipHover?.bet.id;
  const hoveredChips = useMemo(() => hoveredBetId ? bets.filter((chip) => chip.betId === hoveredBetId) : [], [bets, hoveredBetId]);
  const [owner, setOwner] = useState<ChipOwner>('red'), [hover, setHover] = useState<RouletteBet | null>(null), [debugOverlay, setDebugOverlay] = useState(false);
  const [status, setStatus] = useState('読込中'), [result, setResult] = useState<number | null>(null), [metrics, setMetrics] = useState({ cssWidth: 0, cssHeight: 0, pixelWidth: 0, pixelHeight: 0, dpr: 0, calls: 0, triangles: 0, fps: 0 });
  const [reveal, setReveal] = useState<number | null>(null), lastResult = useRef<number | null>(null);
  const [environmentVisible, setEnvironmentVisible] = useState(true), [vipVisible, setVipVisible] = useState(true), [farVisible, setFarVisible] = useState(true);
  const [backgroundLights, setBackgroundLights] = useState(true), [backgroundBrightness, setBackgroundBrightness] = useState(1), [tableBrightness, setTableBrightness] = useState(1);
  const [fogEnabled, setFogEnabled] = useState(false), [fogStrength, setFogStrength] = useState(.04), [wireframe, setWireframe] = useState(false);
  const debug = import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1';
  const showMetrics = debug || backgroundDebug;
  useEffect(() => {
    if (!host.current) return;
    const instance = new IntegratedTableScene(host.current, (snapshot) => { setStatus(snapshot.state); setResult(snapshot.result); if (snapshot.state === '結果' && snapshot.result !== null && lastResult.current !== snapshot.result) { lastResult.current = snapshot.result; revealActive.current = true; setChipHover(null); cancelPendingDrag(); setReveal(snapshot.result); setFocus('result'); instance.setCameraFocus('result'); } if (snapshot.result === null) lastResult.current = null; }, setHover); scene.current = instance;
    const resize = () => { if (showMetrics) setMetrics(instance.getMetrics()); }; window.addEventListener('resize', resize); const timer = showMetrics ? window.setInterval(resize, 500) : 0;
    return () => {
      if (timer) clearInterval(timer);
      window.removeEventListener('resize', resize);
      instance.dispose();
      scene.current = null;
      void betCloseAudio.current?.close().catch(() => {});
      betCloseAudio.current = null;
    };
  }, []);
  useEffect(() => { scene.current?.setBackgroundVisible(environmentVisible); }, [environmentVisible]);
  useEffect(() => { scene.current?.setVipVisible(vipVisible); }, [vipVisible]);
  useEffect(() => { scene.current?.setCasinoFloorVisible(farVisible); }, [farVisible]);
  useEffect(() => { scene.current?.setBackgroundLighting(backgroundLights, backgroundBrightness); }, [backgroundLights, backgroundBrightness]);
  useEffect(() => { scene.current?.setTableLighting(tableBrightness); }, [tableBrightness]);
  useEffect(() => { scene.current?.setBackgroundFog(fogEnabled, fogStrength); }, [fogEnabled, fogStrength]);
  useEffect(() => { scene.current?.setBackgroundWireframe(wireframe); }, [wireframe]);
  useEffect(() => { scene.current?.setBets(bets); }, [bets]);
  useEffect(() => { scene.current?.setPreparedChips(owner, selection, dragging); }, [owner, selection, dragging]);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (pointer.current?.id !== event.pointerId) return;
      if (revealActive.current || phase.current !== 'open') { cancelPendingDrag(); return; }
      if (isUiAt(event.clientX, event.clientY)) scene.current?.previewBoardAt(-10000, -10000);
      else scene.current?.previewBoardAt(event.clientX, event.clientY);
    };
    const up = (event: PointerEvent) => {
      const active = pointer.current;
      if (!active || active.id !== event.pointerId) return;
      if (revealActive.current || phase.current !== 'open') { cancelPendingDrag(); return; }
      pointer.current = null;
      setDragging(false);
      const bet = scene.current?.dropBoardAt(event.clientX, event.clientY, !isUiAt(event.clientX, event.clientY));
      if (!bet) return;
      const batchId = `table-bet-${crypto.randomUUID()}`;
      setBets((items) => addBetBatch(items, { playerId: active.owner, betId: bet.id, batchId, denominations: active.denominations }, true));
      setSelection([]);
    };
    const cancel = (event: PointerEvent) => { if (pointer.current?.id === event.pointerId) cancelPendingDrag(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') cancelPendingDrag(); };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('lostpointercapture', cancel, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('lostpointercapture', cancel, true);
      window.removeEventListener('keydown', key);
    };
  }, [cancelPendingDrag]);
  const chooseFocus = (next: TableFocus) => { setChipHover(null); setFocus(next); scene.current?.setCameraFocus(next); };
  const closeBets = (startSpin: boolean) => {
    const current = scene.current;
    if (settlementActive.current || phase.current !== 'open' || !current?.snapshot.current) return;
    current.clearPlayerReturns();
    setSettlementError('');
    changeBetPhase('focusing');
    setChipHover(null);
    cancelPendingDrag();
    spinAfterClose.current = startSpin;
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
    if (startSpin) {
      current.prepareSpinAudio();
      unlockResultAudio();
    }
    setFocus('board');
    current.setCameraFocus('board', () => {
      if (phase.current === 'focusing') changeBetPhase('presenting');
    });
  };
  const handleBetClosePresentationComplete = useCallback(() => {
    if (phase.current !== 'presenting') return;
    changeBetPhase('closed');
    setFocus('wheel');
    scene.current?.setCameraFocus('wheel');
    if (spinAfterClose.current) {
      spinAfterClose.current = false;
      scene.current?.spin();
    }
  }, [changeBetPhase]);
  const spin = () => {
    if (settlementActive.current) return;
    if (phase.current === 'open') closeBets(true);
    else if (phase.current === 'closed') {
      unlockResultAudio();
      chooseFocus('wheel');
      scene.current?.spin();
    }
  };
  const resetRound = () => {
    if (settlementActive.current || phase.current === 'focusing' || phase.current === 'presenting') return;
    scene.current?.clearPlayerReturns();
    scene.current?.reset();
    setSettlementError('');
    changeBetPhase('open');
  };
  const startSettlement = (number: number, chips: readonly PlacedBetChip[], demo = false) => {
    const current = scene.current;
    if (!current || settlementActive.current) return;
    settlementActive.current = true;
    revealActive.current = true;
    setReveal(null);
    setSettling(true);
    setSettlementStatus(demo ? '配当演出デモ' : '配当準備中');
    setSettlementError('');
    setChipHover(null);
    cancelPendingDrag();
    setFocus('board');
    if (demo) current.setBets(chips);
    current.setCameraFocus('board', () => {
      void current.settleChips(chips, number, betCloseAudio.current, (stage: SettlementStage) => {
        setSettlementStatus(SETTLEMENT_STATUS[stage]);
      }, demo).then((completed) => {
        if (!completed || scene.current !== current) return;
        if (!demo) setBets([]);
        setSelection([]);
        changeBetPhase('open');
      }).catch((error: unknown) => {
        if (scene.current !== current) return;
        console.error('Roulette settlement failed', error);
        current.clearPlayerReturns();
        current.setBets(demo ? [] : chips);
        setSettlementError('コイン処理を完了できませんでした');
      }).finally(() => {
        if (scene.current !== current) return;
        settlementActive.current = false;
        revealActive.current = false;
        setSettling(false);
        setSettlementStatus('');
      });
    });
  };
  const previewSettlement = () => {
    if (bets.length || !open || status !== '静かな卓' || pointer.current || selection.length) return;
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
    const sample = addBetBatch(
      addBetBatch(
        addBetBatch([], { playerId:'red', betId:'straight:15', batchId:'demo-red', denominations:[100] }, true),
        { playerId:'blue', betId:'straight:15', batchId:'demo-blue', denominations:[10,1] }, true),
      { playerId:'green', betId:'straight:12', batchId:'demo-green', denominations:[10,100] }, true);
    startSettlement(15, sample, true);
  };
  const startBetDrag = (event: React.PointerEvent<HTMLElement>, player: ChipOwner) => {
    if (revealActive.current || phase.current !== 'open' || !event.isPrimary || event.button !== 0 || pointer.current) return;
    setOwner(player);
    setChipHover(null);
    if (!selection.length) return;
    event.preventDefault();
    const target = event.currentTarget;
    pointer.current = { id: event.pointerId, owner: player, target, denominations: selection };
    target.setPointerCapture(event.pointerId);
    setDragging(true);
    scene.current?.beginBoardDrag(player, selection);
  };
  const startTrayDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const picked = scene.current?.pickTray(event.clientX, event.clientY);
    if (picked) startBetDrag(event, picked);
  };
  const hoverChipStack = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || pointer.current || revealActive.current || closing) return;
    const { clientX, clientY } = event;
    const bet = !isUiAt(clientX, clientY) && scene.current?.pickBetStack(clientX, clientY);
    setChipHover(bet ? { bet, x: clientX, y: clientY } : null);
  };
  return <main className="integrated-demo">
    <div className="integrated-game-layer" inert={reveal !== null || closing || settling}>
    <div className="integrated-scene" ref={host} aria-label="ルーレットテーブル統合3Dシーン" onPointerDown={startTrayDrag} onPointerMove={hoverChipStack} onPointerLeave={() => setChipHover(null)} />
    <div className="integrated-shade" />
    <header className="integrated-topbar"><div className="brand"><span className="brand-mark">✦</span><span>MAISON <i>DU</i> JEU</span></div><span className="integrated-tag"><i className="live-dot" /> EUROPEAN ROULETTE · LIVE TABLE</span><span className="integrated-size">2.82 × 1.48 m</span></header>
    <section className="integrated-title"><div className="eyebrow">THE TABLE OF FORTUNE</div><h1>ルーレットテーブル</h1><span role="status">{settlementStatus || settlementError || status}{result !== null && !settlementStatus ? ` · ${result}` : ''}</span></section>
    <nav className="integrated-focus" aria-label="カメラ視点">{([['table','卓全体'],['wheel','ルーレット'],['board','ベット盤'],['result','結果']] as const).map(([key,label]) => <button key={key} className={focus === key ? 'active' : ''} onClick={() => chooseFocus(key)}>{label}</button>)}<button onClick={() => void scene.current?.toggleFullscreen()}>全画面</button></nav>
    <section className="integrated-controls">
      <div className="integrated-colors"><i style={{ '--chip-color': CHIP_OWNERS[owner].color } as React.CSSProperties} />
        <select aria-label="プレイヤーのチップ色" value={owner} disabled={!open || dragging}
          onChange={(event) => setOwner(event.target.value as ChipOwner)}>
          {(Object.keys(CHIP_OWNERS) as ChipOwner[]).map((key) => <option key={key} value={key}>Player {CHIP_PLAYER_NUMBERS[key]} · {CHIP_OWNERS[key].name}</option>)}
        </select>
      </div>
      <div className="integrated-bet">{hover ? <><b>{hover.label}</b><span>{hover.numbers.length} numbers · {hover.multiplier}:1</span></> : <><b>盤面を選択</b><span>ベット内容がここに表示されます</span></>}</div>
      <div className="integrated-actions"><button onClick={() => closeBets(false)} className={open ? '' : 'locked'} disabled={!open}>{open ? '受付中' : '受付停止'}</button><button onClick={spin} disabled={closing || status === '回転中'}>回転</button><button onClick={resetRound} disabled={closing}>リセット</button><button disabled={!open || dragging || !bets.some((chip) => chip.owner === owner)} onClick={() => setBets((items) => undoBetChip(items, owner))}>自分の直前BETを取消</button></div>
      <BetAmountControls owner={owner} selection={selection} locked={!open} dragging={dragging}
        onAdd={(value) => setSelection((items) => [...items, value])}
        onUndo={() => setSelection((items) => items.slice(0, -1))}
        onClear={() => setSelection([])} onDrag={(event) => startBetDrag(event, owner)} />
    </section>
    {(debug || backgroundDebug) && <aside className="dev-panel integrated-debug"><div className="dev-title"><span className="dev-dot" /> INTEGRATED LAB · DEV</div><div className="dev-readout"><span>CSS / px / DPR</span><b>{metrics.cssWidth}×{metrics.cssHeight} / {metrics.pixelWidth}×{metrics.pixelHeight} / {metrics.dpr}</b></div><div className="dev-readout"><span>draw calls / triangles / FPS</span><b>{metrics.calls} / {metrics.triangles} / {metrics.fps}</b></div><div className="dev-readout"><span>committed chips</span><b>{bets.length}</b></div><div className="dev-readout"><span>wheel / result</span><b>{status} / {result ?? '—'}</b></div><label className="dev-readout"><span>bet overlay</span><input type="checkbox" checked={debugOverlay} onChange={(e) => { setDebugOverlay(e.target.checked); scene.current?.setBoardDebug(e.target.checked); }} /></label><button disabled={!open} onClick={() => closeBets(false)}>受付終了演出を試す</button><button disabled={!open || !!bets.length || !!selection.length || status !== '静かな卓'} onClick={previewSettlement}>配当演出を試す</button><button onClick={() => scene.current?.captureImage()}>描画を保存</button></aside>}
    {backgroundDebug && <aside className="casino-background-panel"><strong>CASINO ENVIRONMENT LAB</strong>
      <label><input type="checkbox" checked={environmentVisible} onChange={e => setEnvironmentVisible(e.target.checked)} /> 背景ON</label>
      <label><input type="checkbox" checked={vipVisible} onChange={e => setVipVisible(e.target.checked)} /> VIPエリア</label>
      <label><input type="checkbox" checked={farVisible} onChange={e => setFarVisible(e.target.checked)} /> 大型カジノ遠景</label>
      <label><input type="checkbox" checked={backgroundLights} onChange={e => setBackgroundLights(e.target.checked)} /> 背景照明</label>
      <label>背景明るさ <input type="range" min="0" max="2" step=".1" value={backgroundBrightness} onChange={e => setBackgroundBrightness(Number(e.target.value))} /></label>
      <label>テーブル明るさ <input type="range" min=".4" max="1.5" step=".05" value={tableBrightness} onChange={e => setTableBrightness(Number(e.target.value))} /></label>
      <label><input type="checkbox" checked={fogEnabled} onChange={e => setFogEnabled(e.target.checked)} /> Fog</label>
      <label>Fog濃度 <input type="range" min=".005" max=".1" step=".005" value={fogStrength} onChange={e => setFogStrength(Number(e.target.value))} /></label>
      <label><input type="checkbox" checked={wireframe} onChange={e => setWireframe(e.target.checked)} /> Wireframe</label>
      <div className="casino-camera-buttons">{([['table','通常'],['board','BET'],['wheel','ルーレット'],['result','当選ポケット'],['background','背景全体']] as const).map(([mode,label]) => <button key={mode} onClick={() => chooseFocus(mode)}>{label}</button>)}</div>
    </aside>}
    </div>
    {chipHover && hoveredChips.length > 0 && !dragging && !closing && !settling && reveal === null && <BetStackTooltip hover={chipHover} chips={hoveredChips} />}
    {betPhase === 'presenting' && <NoMoreBets context={betCloseAudio.current} onComplete={handleBetClosePresentationComplete} />}
    {reveal !== null && <ResultReveal number={reveal}
      onComplete={() => startSettlement(reveal, bets)}
      onStop={() => startSettlement(reveal, bets)} />}
  </main>;
}
function isUiAt(x: number, y: number) { return !!document.elementFromPoint(x, y)?.closest('.integrated-topbar,.integrated-title,.integrated-focus,.integrated-controls,.integrated-debug'); }
