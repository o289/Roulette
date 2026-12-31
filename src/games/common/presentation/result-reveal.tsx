import { RESULT_REVEAL_MS } from "../../../../shared/round-timing.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  JEWEL_POCKETS,
  pocketColor,
  pocketLabel,
} from "../../../../shared/games/common/roulette.ts";

export const RESULT_REVEAL_TIMING = {
  totalMs: RESULT_REVEAL_MS,
  dimMs: 500,
  frameMs: 500,
  numberMs: 800,
  tailMs: 1170,
  holdMs: 2400,
  fadeMs: 500,
} as const;
type ResultRevealProps = {
  number: number;
  onFadeStart?: () => void;
  onComplete?: () => void;
  /** ここから下は、何も渡さなければ本番の値。確認用の画面が変える。 */
  duration?: number;
  sound?: boolean;
  volume?: number;
  particleCount?: number;
  scale?: number;
  frameScale?: number;
  sheen?: number;
  /** 増やすと、最初から再生し直す。 */
  run?: number;
  stopped?: boolean;
  /** 止めずに通すキー。 */
  allowKey?: (event: React.KeyboardEvent<HTMLDivElement>) => boolean;
  children?: ReactNode;
};
let audioContext: AudioContext | null = null;
type Voice = {
  oscillator: OscillatorNode;
  gain: GainNode;
  filter: BiquadFilterNode;
  master: GainNode;
};
/** ブラウザの音を使える状態にする。利用者の操作の中で呼ぶ。 */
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

/** 当選番号の演出を出し、決まった時間で終える。 */
export function ResultReveal({
  number,
  onFadeStart,
  onComplete,
  duration = RESULT_REVEAL_MS / 1000,
  sound = true,
  volume = 0.32,
  particleCount = 12,
  scale = 1,
  frameScale = 1,
  sheen = 0.65,
  run = 0,
  stopped = false,
  allowKey,
  children,
}: ResultRevealProps) {
  const [finishedRun, setFinishedRun] = useState<number>();
  const playing = !stopped && finishedRun !== run;
  const fired = useRef(false);
  const callbacks = useRef({ onFadeStart, onComplete });
  callbacks.current = { onFadeStart, onComplete };
  const soundSettings = useRef({ sound, volume });
  soundSettings.current = { sound, volume };
  const voices = useRef<Voice[]>([]);
  useEffect(() => {
    if (!sound) stopVoices(voices.current);
  }, [sound]);
  const { color, label } = attributes(number);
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
      Math.max(0, duration * 1000 - RESULT_REVEAL_TIMING.fadeMs),
    );
    const finish = window.setTimeout(() => {
      setFinishedRun(run);
      if (!fired.current) {
        fired.current = true;
        callbacks.current.onComplete?.();
      }
    }, duration * 1000);
    return () => {
      clearTimeout(frame);
      clearTimeout(impact);
      clearTimeout(tail);
      clearTimeout(fadeStart);
      clearTimeout(finish);
      stopVoices(voices.current);
    };
  }, [number, run, playing, duration]);
  const blockGameKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (allowKey?.(event)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div
      key={`${run}-${number}`}
      className={`result-reveal ${playing ? "is-playing" : "is-finished"}`}
      data-testid="result-reveal"
      data-result-number={pocketLabel(number)}
      data-result-color={color}
      style={
        {
          "--result-duration": `${duration}s`,
          "--number-scale": scale,
          "--frame-scale": frameScale,
          "--sheen-opacity": sheen,
        } as React.CSSProperties
      }
      role="dialog"
      aria-modal="true"
      aria-label={`Winning number ${pocketLabel(number)}`}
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
          data-jewel={JEWEL_POCKETS.some((jewel) => jewel.id === number) ? "true" : undefined}
        >
          <span className="medallion-diamond medallion-left">◆</span>
          <span className="medallion-diamond medallion-right">◆</span>
          <div className="medallion-ring ring-outer" />
          <div className="medallion-ring ring-middle" />
          <div className="medallion-ring ring-inner" />
          <div className="medallion-core">
            <strong>{pocketLabel(number)}</strong>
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
      {children}
    </div>
  );
}
