import { useState } from "react";
import { JEWELRY_ORDER, pocketLabel } from "../../../../shared/games/common/roulette.ts";
import { RESULT_REVEAL_MS } from "../../../../shared/round-timing.ts";
import { LabControls } from "./lab-controls.tsx";
import { ResultReveal, unlockResultAudio } from "./result-reveal.tsx";

/**
 * 確認用: 当選番号の演出に、操作欄をつけて出す。
 *
 * 使う部品:
 * - ResultReveal: 本番の演出
 * - unlockResultAudio: 再生し直す時に、音を有効にする
 * - LabControls: 開発パネルの操作欄の場所へ出す
 */
export function ResultRevealDemo({ number }: { number: number }) {
  const [selectedNumber, setSelectedNumber] = useState(number);
  const [sound, setSound] = useState(true),
    [volume, setVolume] = useState(0.32),
    [particleCount, setParticleCount] = useState(12),
    [scale, setScale] = useState(1),
    [frameScale, setFrameScale] = useState(1);
  const [duration, setDuration] = useState(RESULT_REVEAL_MS / 1000),
    [activeDuration, setActiveDuration] = useState(RESULT_REVEAL_MS / 1000),
    [stopped, setStopped] = useState(false),
    [run, setRun] = useState(0),
    [sheen, setSheen] = useState(0.65),
    [fullscreenError, setFullscreenError] = useState("");
  const toggleFullscreen = async () => {
    setFullscreenError("");
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      setFullscreenError("この環境では全画面表示を利用できません");
    }
  };
  return (
    <ResultReveal
      number={selectedNumber}
      duration={activeDuration}
      sound={sound}
      volume={volume}
      particleCount={particleCount}
      scale={scale}
      frameScale={frameScale}
      sheen={sheen}
      run={run}
      stopped={stopped}
      allowKey={(event) =>
        event.key === "Tab" || Boolean((event.target as HTMLElement).closest(".result-demo-panel"))
      }
    >
      <LabControls>
        <aside className="result-demo-panel" aria-label="演出デモ設定">
          <label>
            数字{" "}
            <select
              value={selectedNumber}
              onChange={(e) => setSelectedNumber(Number(e.target.value))}
            >
              {JEWELRY_ORDER.map((pocket) => (
                <option key={pocket} value={pocket}>
                  {pocketLabel(pocket)}
                </option>
              ))}
            </select>
          </label>
          <label>
            時間{" "}
            <input
              aria-label="演出時間"
              type="range"
              min="2"
              max="8"
              step=".5"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
            />
            {duration}s
          </label>
          <label>
            数字サイズ{" "}
            <input
              aria-label="数字の拡大率"
              type="range"
              min=".8"
              max="1.25"
              step=".05"
              value={scale}
              onChange={(e) => setScale(Number(e.target.value))}
            />
          </label>
          <label>
            枠サイズ{" "}
            <input
              aria-label="フレームのサイズ"
              type="range"
              min=".8"
              max="1.2"
              step=".05"
              value={frameScale}
              onChange={(e) => setFrameScale(Number(e.target.value))}
            />
          </label>
          <label>
            粒子{" "}
            <input
              aria-label="粒子の量"
              type="range"
              min="0"
              max="24"
              value={particleCount}
              onChange={(e) => setParticleCount(Number(e.target.value))}
            />
          </label>
          <label>
            光沢{" "}
            <input
              aria-label="光沢の強さ"
              type="range"
              min="0"
              max="1"
              step=".05"
              value={sheen}
              onChange={(e) => setSheen(Number(e.target.value))}
            />
          </label>
          <label>
            音量{" "}
            <input
              aria-label="効果音の音量"
              type="range"
              min="0"
              max="1"
              step=".05"
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
          </label>
          <label>
            <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />{" "}
            効果音
          </label>
          <button
            data-lab-play
            onClick={() => {
              unlockResultAudio();
              setActiveDuration(duration);
              setStopped(false);
              setRun((value) => value + 1);
            }}
          >
            再生・再再生
          </button>
          <button onClick={() => setStopped(true)}>停止</button>
          <button onClick={() => void toggleFullscreen()}>全画面</button>
          {fullscreenError && <span role="status">{fullscreenError}</span>}
        </aside>
      </LabControls>
    </ResultReveal>
  );
}
