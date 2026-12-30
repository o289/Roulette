import { useEffect, useRef } from "react";
import { unlockBetCloseAudio } from "../../common/presentation/no-more-bets.tsx";

/**
 * 部屋で使う音の出力を1つだけ持つ。ブラウザの制限のため、画面を押した時に作って使えるようにし、
 * 部屋を閉じる時に閉じる。
 */
export function useRoomAudio() {
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    const unlock = () => {
      audio.current = unlockBetCloseAudio(audio.current);
    };
    window.addEventListener("pointerdown", unlock, true);
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      void audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, []);
  return audio;
}
