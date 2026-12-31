import { useRef } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { unlockBetCloseAudio } from "../../../../games/common/presentation/no-more-bets.tsx";
import type { ActionSound } from "../../../../games/splender-roulette/action-sound.ts";
import { playActionSound } from "../../../../games/splender-roulette/action-sound-audio.ts";

const SOUNDS = [
  ["gem", "宝石の獲得"],
  ["buy", "カードの購入"],
  ["reserve", "カードの予約"],
  ["upgrade", "割引強化"],
] as const;

/** 「行動の効果音」の確認画面。本番と同じ音を、1つずつ再生できる。 */
export default function ActionSoundsDemo() {
  const audio = useRef<AudioContext | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const play = async (kind: ActionSound) => {
    audio.current = unlockBetCloseAudio(audio.current);
    // 最初の1回は、音が使えるようになるのを待ってから鳴らす。
    await audio.current?.resume().catch(() => {});
    stop.current?.();
    stop.current = playActionSound(audio.current, kind);
  };
  return (
    <>
      <LabControls>
        {SOUNDS.map(([kind, label]) => (
          <button key={kind} type="button" data-lab-play onClick={() => void play(kind)}>
            {label}の音を再生
          </button>
        ))}
      </LabControls>
      <main style={{ minHeight: "100dvh", background: "#1f4d33", color: "#f4e7c8" }}>
        <h2 style={{ textAlign: "center", paddingTop: "40dvh" }}>行動の効果音</h2>
      </main>
    </>
  );
}
