import { BET_CLOSE_MS } from "../../../../shared/round-timing.ts";
import { useLayoutEffect, useRef } from "react";

const TIMING = { intro: 300, text: 300, fadeStart: 1600, end: BET_CLOSE_MS };
const CUE_SECONDS = 0.58;

export function unlockBetCloseAudio(context: AudioContext | null) {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
  } catch {
    // 音声が使えない環境でも演出を続行する。
  }
  return context;
}

function playCue(context: AudioContext | null) {
  if (!context || context.state !== "running") return;
  try {
    const buffer = context.createBuffer(
      1,
      Math.ceil(context.sampleRate * CUE_SECONDS),
      context.sampleRate,
    );
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const t = i / context.sampleRate;
      const attack = Math.min(1, t / 0.012);
      const tail = Math.min(1, (CUE_SECONDS - t) / 0.09);
      const bassPhase = 2 * Math.PI * (44 * t + (34 * (1 - Math.exp(-t * 8))) / 8);
      const low = 0.31 * Math.sin(bassPhase) * Math.exp(-8 * t);
      const brass =
        (0.085 * Math.sin(2 * Math.PI * 536 * t) +
          0.047 * Math.sin(2 * Math.PI * 903 * t) +
          0.024 * Math.sin(2 * Math.PI * 1431 * t)) *
        Math.exp(-11 * t);
      samples[i] = (low + brass) * attack * tail;
    }
    const source = context.createBufferSource(),
      gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = 0.44;
    source.connect(gain).connect(context.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
    return source;
  } catch {
    // 音声再生に失敗してもアニメーションを最後まで進める。
  }
}

export function NoMoreBets({
  context,
  onComplete,
}: {
  context: AudioContext | null;
  onComplete?: () => void;
}) {
  const backdrop = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!backdrop.current || !panel.current || !text.current || !top.current || !bottom.current)
      return;
    const animations: Animation[] = [];
    let active = true;
    let cue: AudioBufferSourceNode | undefined;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animate = (element: HTMLElement, frames: Keyframe[], duration: number, delay = 0) => {
      const animation = element.animate(frames, { duration, delay, fill: "both" });
      animations.push(animation);
      return animation;
    };
    const fade = (opacity: number) => [
      { opacity: 0, offset: 0, easing: "ease-out" },
      { opacity, offset: TIMING.intro / TIMING.end },
      { opacity, offset: TIMING.fadeStart / TIMING.end, easing: "ease-in" },
      { opacity: 0, offset: 1 },
    ];

    const dim = animate(backdrop.current, fade(0.4), TIMING.end);
    const band = animate(panel.current, fade(1), TIMING.end);
    const lineFrames = reducedMotion
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ transform: "scaleX(0)", easing: "ease-out" }, { transform: "scaleX(1)" }];
    const line = animate(top.current, lineFrames, TIMING.intro);
    animate(bottom.current, lineFrames, TIMING.intro);
    animate(
      text.current,
      [
        { opacity: 0, transform: reducedMotion ? "none" : "scale(.96)", easing: "ease-out" },
        { opacity: 1, transform: "none" },
      ],
      TIMING.text,
      TIMING.intro,
    );

    void line.finished.then(
      () => {
        if (active) cue = playCue(context);
      },
      () => {},
    );
    void Promise.all([dim.finished, band.finished]).then(
      () => {
        if (active) onComplete?.();
      },
      () => {},
    );

    return () => {
      active = false;
      for (const animation of animations) animation.cancel();
      try {
        cue?.stop();
      } catch {
        /* 再生終了済み */
      }
    };
  }, [context, onComplete]);

  return (
    <div className="bet-close-presentation" role="status" aria-label="BET受付終了">
      <div ref={backdrop} className="bet-close-backdrop" />
      <div ref={panel} className="bet-close-band">
        <div ref={top} className="bet-close-rule bet-close-rule-top" />
        <div ref={text} className="bet-close-copy">
          <p>MAISON DU JEU</p>
          <strong>NO MORE BETS</strong>
          <p lang="ja">BET受付終了</p>
        </div>
        <div ref={bottom} className="bet-close-rule bet-close-rule-bottom" />
      </div>
    </div>
  );
}
