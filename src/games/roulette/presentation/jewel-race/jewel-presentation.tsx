import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { JewelRaceProgress } from "../../../../../shared/games/roulette/modes/jewel-race.ts";
import { jewelPocket } from "../../../../../shared/games/common/roulette.ts";
import { RESULT_REVEAL_MS } from "../../../../../shared/round-timing.ts";
import { drawGemImage } from "../../../common/board/board-texture.ts";
import "../../../../styles/ranked-goal.css";
import "../../../../styles/jewel-race.css";
import { serverNow } from "../../../../network/server-clock.ts";

const IMPACT_MS = 820;
const names = {
  Ruby: "ルビー",
  Sapphire: "サファイア",
  Emerald: "エメラルド",
  Amethyst: "アメジスト",
  Topaz: "トパーズ",
  Onyx: "オニキス",
} as const;

export function JewelCounter({
  progress,
  revealing = false,
}: {
  progress: JewelRaceProgress;
  revealing?: boolean;
}) {
  const reveal = revealing ? progress.reveal : undefined;
  const impactAt = reveal ? reveal.startsAt + IMPACT_MS : 0;
  const [lit, setLit] = useState(() => serverNow() >= impactAt);

  useEffect(() => {
    const remaining = impactAt - serverNow();
    setLit(remaining <= 0);
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setLit(true), remaining);
    return () => window.clearTimeout(timer);
  }, [impactAt]);

  const count = reveal && !lit ? Math.max(0, progress.count - 1) : progress.count;
  const remaining = progress.target - progress.count;
  return (
    <aside
      className={
        revealing ? "ranked-goal-card jewel-counter is-revealing" : "ranked-goal-card jewel-counter"
      }
      aria-label="宝石出現カウンター"
    >
      <span>JEWEL COUNT</span>
      <div className="jewel-counter-icons" aria-hidden="true">
        {Array.from({ length: progress.target }, (_, index) => (
          <i
            key={index}
            className={index === count - 1 && revealing ? "is-new" : undefined}
            data-state={index < count ? "lit" : "off"}
            data-intensity={index === count - 1 && revealing ? remaining : undefined}
          />
        ))}
      </div>
      <output aria-live="polite">
        {count} / {progress.target}
      </output>
    </aside>
  );
}

function playJewelCue(audio: AudioContext | null | undefined, remaining: number) {
  if (!audio || audio.state !== "running" || document.hidden) return;
  const tones =
    remaining === 0
      ? [261.63, 392, 523.25, 659.25, 1046.5]
      : remaining === 1
        ? [392, 523.25, 783.99, 987.77]
        : [523.25, 659.25, 880];
  const start = audio.currentTime;
  const sources = tones.map((tone, index) => {
    const at = start + index * 0.065;
    const source = audio.createOscillator();
    const gain = audio.createGain();
    source.type = index === 0 && remaining === 0 ? "triangle" : "sine";
    source.frequency.value = tone;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(remaining === 0 ? 0.065 : 0.041, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.54);
    source.connect(gain).connect(audio.destination);
    source.start(at);
    source.stop(at + 0.56);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    return { source, gain };
  });
  return () =>
    sources.forEach(({ source, gain }) => {
      source.disconnect();
      gain.disconnect();
    });
}

export function JewelReveal({
  progress,
  audio,
  onComplete,
}: {
  progress: JewelRaceProgress;
  audio?: AudioContext | null;
  onComplete?: () => void;
}) {
  const reveal = progress.reveal;
  const jewel = reveal && jewelPocket(reveal.pocket);
  const remaining = progress.target - progress.count;
  const canvas = useRef<HTMLCanvasElement>(null);
  const callback = useRef(onComplete);
  callback.current = onComplete;
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !jewel) return;
    context.clearRect(0, 0, 280, 280);
    drawGemImage(context, 140, 140, 116, jewel.color);
  }, [jewel]);
  useEffect(() => {
    if (!reveal) return;
    const age = serverNow() - reveal.startsAt;
    let stop: (() => void) | undefined;
    const impact =
      age <= IMPACT_MS + 300
        ? window.setTimeout(
            () => {
              try {
                stop = playJewelCue(audio, remaining);
              } catch {
                /* 音声は任意機能 */
              }
            },
            Math.max(0, IMPACT_MS - age),
          )
        : undefined;
    const finish = window.setTimeout(
      () => callback.current?.(),
      Math.max(0, RESULT_REVEAL_MS - age),
    );
    const silence = () => {
      if (document.hidden) stop?.();
    };
    document.addEventListener("visibilitychange", silence);
    return () => {
      window.clearTimeout(impact);
      window.clearTimeout(finish);
      document.removeEventListener("visibilitychange", silence);
      stop?.();
    };
  }, [reveal, remaining, audio]);
  if (!reveal || !jewel) return null;
  const tier = remaining === 0 ? "final" : remaining === 1 ? "near" : "regular";
  const particles = tier === "final" ? 24 : tier === "near" ? 17 : 11;
  return (
    <section
      className="jewel-reveal"
      data-tier={tier}
      role="status"
      aria-label={tier === "final" ? "FINAL JEWEL" : names[jewel.name]}
      style={
        {
          "--gem-color": jewel.color,
          "--reveal-age": -Math.max(0, serverNow() - reveal.startsAt) + "ms",
        } as CSSProperties
      }
    >
      <div>
        <p>{tier === "final" ? "FINAL JEWEL" : "JEWEL FOUND"}</p>
        <div className="jewel-reveal-stone">
          <canvas ref={canvas} width="280" height="280" aria-hidden="true" />
          {Array.from({ length: particles }, (_, index) => (
            <i
              key={index}
              aria-hidden="true"
              style={
                {
                  "--angle": (index * 360) / particles + "deg",
                  "--spread": 14 + (index % 5) * 2 + "vmin",
                } as CSSProperties
              }
            />
          ))}
        </div>
        <h2>{names[jewel.name]}</h2>
      </div>
    </section>
  );
}
