import { RESULT_REVEAL_MS } from "../../../shared/round-timing.ts";
import { useEffect, useRef, useState } from "react";
import {
  JEWEL_POCKETS,
  JEWELRY_ORDER,
  pocketColor,
  pocketLabel,
} from "../../../shared/roulette.ts";
import { LabControls } from "./lab-controls.tsx";

export const RESULT_REVEAL_TIMING = {
  totalMs: RESULT_REVEAL_MS,
  dimMs: 500,
  frameMs: 500,
  numberMs: 800,
  tailMs: 1170,
  holdMs: 2400,
  fadeMs: 500,
} as const;
type Props = {
  number: number;
  demo?: boolean;
  onFadeStart?: () => void;
  onComplete?: () => void;
  onStop?: () => void;
};
let audioContext: AudioContext | null = null;
type Voice = {
  oscillator: OscillatorNode;
  gain: GainNode;
  filter: BiquadFilterNode;
  master: GainNode;
};
export function unlockResultAudio() {
  try {
    audioContext ??= new window.AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
  } catch {
    /* 音声は任意機能 */
  }
}
function stopVoices(voices: Voice[]) {
  for (const voice of voices.splice(0)) {
    const now = voice.master.context.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, 0.012);
    try {
      voice.oscillator.stop(now + 0.06);
    } catch {
      /* 停止済み */
    }
  }
}

function attributes(number: number) {
  const color = pocketColor(number);
  if (color !== "green" && color !== "red" && color !== "black")
    return { color, label: color.toUpperCase() };
  if (color === "green") return { color, label: "GREEN" };
  return {
    color,
    label: `${color.toUpperCase()} · ${number % 2 ? "ODD" : "EVEN"} · ${number <= 18 ? "1–18" : "19–36"}`,
  };
}

function playCue(kind: "frame" | "impact" | "tail", volume = 0.32) {
  try {
    if (!window.AudioContext) return;
    unlockResultAudio();
    const context = audioContext;
    if (!context) return null;
    const now = context.currentTime;
    const master = context.createGain();
    master.gain.value = Math.max(0, Math.min(volume, 1));
    master.connect(context.destination);
    const oscillator = context.createOscillator(),
      gain = context.createGain(),
      filter = context.createBiquadFilter();
    oscillator.type = kind === "impact" ? "sine" : "triangle";
    oscillator.frequency.setValueAtTime(kind === "impact" ? 92 : kind === "frame" ? 740 : 520, now);
    oscillator.frequency.exponentialRampToValueAtTime(
      kind === "impact" ? 42 : kind === "frame" ? 410 : 260,
      now + (kind === "impact" ? 0.42 : 0.75),
    );
    filter.type = "lowpass";
    filter.frequency.value = kind === "impact" ? 380 : 1800;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(kind === "impact" ? 0.8 : 0.25, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === "impact" ? 0.55 : 0.9));
    oscillator.connect(filter).connect(gain).connect(master);
    oscillator.start(now);
    oscillator.stop(now + 1);
    const voice = { oscillator, gain, filter, master };
    oscillator.onended = () => {
      oscillator.disconnect();
      filter.disconnect();
      gain.disconnect();
      master.disconnect();
    };
    return voice;
  } catch {
    /* 音声再生は任意機能。音がなくても演出を続ける。 */
  }
  return null;
}

export function ResultReveal({ number, demo = false, onFadeStart, onComplete, onStop }: Props) {
  const [selectedNumber, setSelectedNumber] = useState(number);
  const [sound, setSound] = useState(true),
    [volume, setVolume] = useState(0.32),
    [particleCount, setParticleCount] = useState(12),
    [scale, setScale] = useState(1),
    [frameScale, setFrameScale] = useState(1);
  const [duration, setDuration] = useState(RESULT_REVEAL_MS / 1000),
    [activeDuration, setActiveDuration] = useState(RESULT_REVEAL_MS / 1000),
    [playing, setPlaying] = useState(true),
    [run, setRun] = useState(0),
    [sheen, setSheen] = useState(0.65),
    [fullscreenError, setFullscreenError] = useState("");
  const fired = useRef(false);
  const callbacks = useRef({ onFadeStart, onComplete, onStop });
  callbacks.current = { onFadeStart, onComplete, onStop };
  const soundSettings = useRef({ sound, volume });
  soundSettings.current = { sound, volume };
  const voices = useRef<Voice[]>([]);
  useEffect(() => {
    if (!sound) stopVoices(voices.current);
  }, [sound]);
  const { color, label } = attributes(selectedNumber);
  useEffect(() => {
    if (!playing) return;
    fired.current = false;
    const frame = window.setTimeout(() => {
      const s = soundSettings.current;
      if (s.sound) {
        const voice = playCue("frame", s.volume);
        if (voice) voices.current.push(voice);
      }
    }, RESULT_REVEAL_TIMING.frameMs);
    const impact = window.setTimeout(() => {
      const s = soundSettings.current;
      if (s.sound) {
        const voice = playCue("impact", s.volume);
        if (voice) voices.current.push(voice);
      }
    }, RESULT_REVEAL_TIMING.numberMs);
    const tail = window.setTimeout(() => {
      const s = soundSettings.current;
      if (s.sound) {
        const voice = playCue("tail", s.volume * 0.38);
        if (voice) voices.current.push(voice);
      }
    }, RESULT_REVEAL_TIMING.tailMs);
    const fadeStart = window.setTimeout(
      () => {
        callbacks.current.onFadeStart?.();
      },
      Math.max(0, activeDuration * 1000 - RESULT_REVEAL_TIMING.fadeMs),
    );
    const finish = window.setTimeout(() => {
      setPlaying(false);
      if (!fired.current) {
        fired.current = true;
        callbacks.current.onComplete?.();
      }
    }, activeDuration * 1000);
    return () => {
      clearTimeout(frame);
      clearTimeout(impact);
      clearTimeout(tail);
      clearTimeout(fadeStart);
      clearTimeout(finish);
      stopVoices(voices.current);
    };
  }, [selectedNumber, run, playing, activeDuration]);
  const stop = () => {
    setPlaying(false);
    callbacks.current.onStop?.();
  };
  const blockGameKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (demo && (event.target as HTMLElement).closest(".result-demo-panel")) return;
    if (event.key === "Tab" && demo) return;
    event.preventDefault();
    event.stopPropagation();
  };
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
    <div
      key={`${run}-${selectedNumber}`}
      className={`result-reveal ${playing ? "is-playing" : "is-finished"}`}
      data-testid="result-reveal"
      data-result-number={pocketLabel(selectedNumber)}
      data-result-color={color}
      style={
        {
          "--result-duration": `${activeDuration}s`,
          "--number-scale": scale,
          "--frame-scale": frameScale,
          "--sheen-opacity": sheen,
        } as React.CSSProperties
      }
      role="dialog"
      aria-modal="true"
      aria-label={`Winning number ${pocketLabel(selectedNumber)}`}
      onKeyDownCapture={blockGameKeys}
    >
      <div className="result-reveal-backdrop" />
      <div className="result-reveal-rule result-reveal-rule-top" />
      <div className="result-reveal-rule result-reveal-rule-bottom" />
      <div className="result-reveal-content">
        <div className="result-reveal-heading">
          <i /> <span>WINNING NUMBER</span> <i />
        </div>
        <div
          className={`result-medallion ${color}`}
          data-jewel={
            JEWEL_POCKETS.some((jewel) => jewel.id === selectedNumber) ? "true" : undefined
          }
        >
          <span className="medallion-diamond medallion-left">◆</span>
          <span className="medallion-diamond medallion-right">◆</span>
          <div className="medallion-ring ring-outer" />
          <div className="medallion-ring ring-middle" />
          <div className="medallion-ring ring-inner" />
          <div className="medallion-core">
            <strong>{pocketLabel(selectedNumber)}</strong>
          </div>
          <div className="medallion-sheen" />
          {Array.from({ length: particleCount }, (_, i) => (
            <i
              className="gold-particle"
              key={i}
              style={
                {
                  "--angle": `${(i * 360) / Math.max(1, particleCount)}deg`,
                  "--radius": `${Math.min(30, (i % 4) * 2 + 24)}vh`,
                  "--particle-delay": `${1 + (i % 6) * 0.13}s`,
                  "--particle-duration": `${2 + (i % 5) * 0.24}s`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
        <div className="result-reveal-caption">{label}</div>
        <div className="result-reveal-ornament">
          <i />✦<i />
        </div>
      </div>
      {demo && (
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
                setPlaying(true);
                setRun((value) => value + 1);
              }}
            >
              再生・再再生
            </button>
            <button onClick={stop}>停止</button>
            <button onClick={() => void toggleFullscreen()}>全画面</button>
            {fullscreenError && <span role="status">{fullscreenError}</span>}
          </aside>
        </LabControls>
      )}
    </div>
  );
}
