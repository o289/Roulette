import { useEffect, useRef, type RefObject } from "react";
import type { SplenderPhase } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { actionSound } from "./action-sound.ts";
import { playActionSound } from "./action-sound-audio.ts";

/** 部屋の状態の移り変わりを見て、行動の効果音を鳴らす。ゲームの進行は決めない。 */
export function useActionSound(
  phase: SplenderPhase,
  connecting: boolean,
  audio: RefObject<AudioContext | null>,
) {
  const previous = useRef<SplenderPhase | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    // 接続し直している間は、前の段階を忘れる。戻った直後に、古い行動の音を鳴らさないため。
    if (connecting) {
      previous.current = null;
      return;
    }
    const kind = actionSound(previous.current, phase);
    previous.current = phase;
    if (!kind) return;
    stop.current?.();
    stop.current = playActionSound(audio.current, kind);
  }, [audio, connecting, phase]);
  // 画面を閉じる時は、鳴っている音を止める。
  useEffect(() => () => stop.current?.(), []);
}
