import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import type { GrandSevenStep } from "../../../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import { serverNow } from "../../../network/server-clock.ts";
import { playSound } from "../../common/sound/play-sound.ts";
import { GRAND_SEVEN_SOUNDS } from "./effect-sounds.ts";
import { soundCues } from "./sound-cues.ts";

/** 予定の時刻をこれより過ぎた音は、鳴らさない(再接続や途中参加)。 */
const LATE_MS = 500;

/**
 * 演出を始めた出来事の音を、1回だけ予約する。画面が隠れた時、閉じる時、試合が替わる時は止め、
 * 次の出来事では止めない。
 * `key` と `playing` は `useCuePlayback` の値。
 */
export function useEffectSounds(
  state: GrandSevenPublicState | null,
  key: string | null,
  playing: GrandSevenStep | null,
  audio?: RefObject<AudioContext | null>,
) {
  const played = useRef<string | null>(null);
  /** 予約した音の止め方と、鳴り終わる時刻(音の時計の秒)。 */
  const sounds = useRef<{ stop(): void; endsAt: number }[]>([]);

  const play = useEffectEvent((step: GrandSevenStep) => {
    const context = audio?.current;
    if (!context || !state) return;
    sounds.current = sounds.current.filter(({ endsAt }) => endsAt > context.currentTime);
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const { sound, atMs } of soundCues(state, step, reducedMotion)) {
      const waitMs = step.startedAt + atMs - serverNow();
      if (waitMs < -LATE_MS) continue;
      const delay = Math.max(0, waitMs) / 1000;
      const length = Math.max(...GRAND_SEVEN_SOUNDS[sound].parts.map((p) => p.at + p.length));
      sounds.current.push({
        stop: playSound(context, GRAND_SEVEN_SOUNDS[sound], delay),
        endsAt: context.currentTime + delay + length,
      });
    }
  });

  // 次の effect より先に置く(作り直された時に、`played` を消してから予約し直すため)。
  useEffect(() => {
    const stopAll = () => {
      for (const { stop } of sounds.current) stop();
      sounds.current = [];
    };
    const stopWhenHidden = () => {
      if (document.hidden) stopAll();
    };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      stopAll();
      played.current = null;
    };
  }, [state?.gameId]);

  const active = playing !== null;
  useEffect(() => {
    if (!playing || played.current === key) return;
    played.current = key;
    play(playing);
  }, [key, active]);
}
