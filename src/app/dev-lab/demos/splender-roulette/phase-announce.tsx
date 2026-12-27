import { useRef, useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { unlockBetCloseAudio } from "../../../../games/common/presentation/no-more-bets.tsx";
import type { PhaseAnnouncement } from "../../../../games/splender-roulette/phase-announce.ts";
import {
  announceItem,
  SplenderPhaseAnnounce,
  type PhaseAnnounceItem,
} from "../../../../games/splender-roulette/splender-phase-announce.tsx";

/** 「フェーズ切り替えの案内」の確認画面。本番と同じ部品を、何度でも再生できる。 */
export default function PhaseAnnounceDemo() {
  const audio = useRef<AudioContext | null>(null);
  const [item, setItem] = useState<PhaseAnnounceItem | null>(null);
  const play = (kind: PhaseAnnouncement) => {
    audio.current = unlockBetCloseAudio(audio.current);
    setItem((before) => announceItem((before?.id ?? 0) + 1, kind, 2, "あなた"));
  };
  return (
    <>
      <LabControls>
        <button type="button" data-lab-play onClick={() => play("bet")}>
          BETの案内を再生
        </button>
        <button type="button" data-lab-play onClick={() => play("splender")}>
          SPLENDERの案内を再生
        </button>
      </LabControls>
      <main style={{ position: "relative", height: "100dvh", background: "#1f4d33" }}>
        <SplenderPhaseAnnounce item={item} audio={audio} />
      </main>
    </>
  );
}
