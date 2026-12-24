import { useEffect, useRef, useState } from "react";
import { RouletteScene, type SceneSnapshot } from "../scene/roulette-scene.ts";
import { ResultReveal, unlockResultAudio } from "./result-reveal.tsx";
import { pocketColor, pocketLabel } from "../../../shared/roulette.ts";
import { LabControls } from "./lab-controls.tsx";

export function RouletteApp({ profile = false }: { profile?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<RouletteScene | null>(null);
  const [snapshot, setSnapshot] = useState<SceneSnapshot>({
    state: "読み込み中",
    elapsed: 0,
    rotorSpeed: 0.35,
    ballSpeed: 0,
    result: null,
  });
  const [reveal, setReveal] = useState<number | null>(null);
  const lastResult = useRef<number | null>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    const scene = new RouletteScene(
      hostRef.current,
      (next) => {
        setSnapshot(next);
        if (next.state === "結果" && next.result !== null && lastResult.current !== next.result) {
          lastResult.current = next.result;
          setReveal(next.result);
          scene.focusWinningPocket();
        }
        if (next.result === null) lastResult.current = null;
      },
      profile,
    );
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [profile]);

  const spin = () => {
    unlockResultAudio();
    sceneRef.current?.spin();
  };
  const reset = () => sceneRef.current?.reset();

  const unavailable = snapshot.state === "読み込み中" || snapshot.state === "読込エラー";
  const spinUnavailable = unavailable || snapshot.state === "回転中";

  return (
    <main className="salon">
      <div className="roulette-game-layer" inert={reveal !== null}>
        <div className="scene" ref={hostRef} aria-label="3Dルーレット" />
        <div className="vignette" />
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark">✦</span>
            <span>
              MAISON <i>DU</i> JEU
            </span>
          </div>
          <div className="table-tag">
            <span className="live-dot" /> PRIVATE SALON <span className="tag-sep">/</span> EUROPEAN
            WHEEL
          </div>
          <div className="table-tag localized-tag">ヨーロピアンルーレット · 37 ポケット</div>
        </header>
        <section className="title-block">
          <div className="eyebrow">THE ART OF CHANCE</div>
          <h1>ルーレット</h1>
          <div className="gold-rule">
            <span>◇</span>
          </div>
        </section>
        {snapshot.result !== null && reveal === null && (
          <div className="result-card">
            <span className="result-label">WINNING NUMBER</span>
            <strong className={pocketColor(snapshot.result)}>{pocketLabel(snapshot.result)}</strong>
          </div>
        )}
        <footer className="controls">
          <div className="hint">
            <span className="hint-icon">◉</span>
            <span role="status">
              {unavailable
                ? snapshot.state === "読み込み中"
                  ? "ルーレットを読み込み中"
                  : "ルーレットを読み込めませんでした。ページを再読み込みしてください"
                : snapshot.state === "回転中"
                  ? "ボールの行方をお楽しみください"
                  : snapshot.state === "再試行"
                    ? "もう一度スピンしてください"
                    : snapshot.result !== null
                      ? "結果を確認して、次のスピンへ"
                      : "ボールを放ち、運命の行方を見届ける"}
            </span>
          </div>
          <div className="actions">
            {snapshot.result !== null && (
              <button className="quiet-button" onClick={reset}>
                もう一度
              </button>
            )}
            <button className="spin-button" onClick={spin} disabled={spinUnavailable}>
              <span className="button-icon">✧</span>
              <span>{snapshot.state === "回転中" ? "回転中" : "スピン"}</span>
              <span className="button-arrow">↗</span>
            </button>
          </div>
        </footer>
        <LabControls>
          <aside className="dev-panel">
            <div className="dev-title">
              <span className="dev-dot" /> PHYSICS LAB <span className="dev-sub">DEV ONLY</span>
            </div>
            <div className="dev-readout">
              <span>回転盤</span>
              <b>
                {snapshot.rotorSpeed.toFixed(2)} <i>rad/s</i>
              </b>
            </div>
            <div className="dev-readout">
              <span>ボール</span>
              <b>
                {snapshot.ballSpeed.toFixed(2)} <i>m/s</i>
              </b>
            </div>
            <div className="dev-readout">
              <span>経過時間</span>
              <b>
                {snapshot.elapsed.toFixed(1)} <i>s</i>
              </b>
            </div>
            <button data-lab-play onClick={spin} disabled={spinUnavailable}>
              物理スピン
            </button>
            <button onClick={reset} disabled={unavailable}>
              リセット
            </button>
            <button disabled={unavailable} onClick={() => sceneRef.current?.captureImage()}>
              描画を保存
            </button>
            <small>固定Δt · CCD · Rapier 3D</small>
          </aside>
        </LabControls>
      </div>
      {reveal !== null && (
        <ResultReveal
          number={reveal}
          onFadeStart={() => sceneRef.current?.restoreCameraFocus()}
          onComplete={() => setReveal(null)}
          onStop={() => {
            setReveal(null);
            sceneRef.current?.restoreCameraFocus();
          }}
        />
      )}
    </main>
  );
}
