import { useEffect, useRef } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { unlockBetCloseAudio } from "../../../../games/common/presentation/no-more-bets.tsx";
import { playSound } from "../../../../games/common/sound/play-sound.ts";
import {
  GRAND_SEVEN_SOUNDS,
  type GrandSevenSound,
} from "../../../../games/grand-seven/sound/effect-sounds.ts";

const SOUNDS = [
  ["card", "カード"],
  ["bonus", "加算"],
  ["double", "×2"],
  ["freeze", "FREEZE"],
  ["flipThree", "FLIP THREE"],
  ["secondChance", "SECOND CHANCE"],
  ["grandSeven", "GRAND SEVEN"],
] as const;

/** 「効果音」の確認画面。本番と同じ音を、1つずつ再生できる。 */
export default function EffectSoundsDemo() {
  const audio = useRef<AudioContext | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      void audio.current?.close().catch(() => {});
      audio.current = null;
    },
    [],
  );
  const play = async (name: GrandSevenSound) => {
    audio.current = unlockBetCloseAudio(audio.current);
    // 最初の1回は、音が使えるようになるのを待ってから鳴らす。
    await audio.current?.resume().catch(() => {});
    stop.current?.();
    stop.current = playSound(audio.current, GRAND_SEVEN_SOUNDS[name]);
  };
  return (
    <>
      <LabControls>
        {SOUNDS.map(([name, label]) => (
          <button key={name} type="button" data-lab-play onClick={() => void play(name)}>
            {label}の音を再生
          </button>
        ))}
      </LabControls>
      <main style={{ minHeight: "100dvh", background: "#1f4d33", color: "#f4e7c8" }}>
        <h2 style={{ textAlign: "center", paddingTop: "40dvh" }}>効果音</h2>
      </main>
    </>
  );
}
