import { useEffect, useRef, useState } from "react";
import { LabControls } from "../../../common/presentation/lab-controls.tsx";
import type { DeathmatchState } from "../../../../../shared/games/roulette/public-room-state.ts";
import type { Standing } from "../../../../../shared/games/roulette/modes/standings.ts";
import { MatchOutcome } from "../deathmatch/match-results.tsx";
import { FinalRoundBanner, RankedLeaderboard } from "./ranked-presentation.tsx";

const before: Standing[] = [
  { owner: "red", rank: 1, assets: 5000, totalBet: 2400, eliminated: false },
  { owner: "blue", rank: 2, assets: 4000, totalBet: 1800, eliminated: false },
  { owner: "green", rank: 3, assets: 2600, totalBet: 4700, eliminated: false },
];
const after: Standing[] = [
  { owner: "blue", rank: 1, assets: 8250, totalBet: 2600, eliminated: false },
  { owner: "red", rank: 2, assets: 3600, totalBet: 3800, eliminated: false },
  { owner: "green", rank: 3, assets: 0, totalBet: 7300, eliminated: true },
];
type View = "standings" | "finalRound" | "results";

export default function RankedDemo() {
  const [view, setView] = useState<View>("standings");
  const [started, setStarted] = useState(Date.now);
  const audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      void audio.current?.close().catch(() => {});
    },
    [],
  );
  function change(next: View) {
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => {});
    } catch {
      /* 音声は任意機能 */
    }
    setStarted(Date.now());
    setView(next);
  }
  const match: DeathmatchState = {
    roundNumber: 10,
    minimumBet: 250,
    nextMinimumBet: 250,
    endsAt: null,
    players: {},
    result: { kind: "win", winners: ["blue"] },
    finishedAt: started - 6000,
    competition: {
      initialFunds: 5000,
      roundLimit: 10,
      settledRounds: 10,
      standings: after,
      presentation: {
        kind: "standings",
        id: started,
        startsAt: started,
        endsAt: started + 1400,
        previous: before,
        newLeader: "blue",
      },
    },
  };
  return (
    <main className="integrated-stage">
      <LabControls>
        <nav className="match-demo-tools" aria-label="SIMPLE演出デモ">
          <button data-lab-play type="button" onClick={() => change("standings")}>
            順位変動を再生
          </button>
          <button data-lab-play type="button" onClick={() => change("finalRound")}>
            FINAL ROUNDを再生
          </button>
          <button data-lab-play type="button" onClick={() => change("results")}>
            最終結果を表示
          </button>
        </nav>
      </LabControls>
      {view === "standings" && (
        <RankedLeaderboard key={started} match={match} owner="red" visible audio={audio.current} />
      )}
      {view === "finalRound" && (
        <FinalRoundBanner
          key={started}
          event={{ kind: "finalRound", id: started, startsAt: started, endsAt: started + 1700 }}
          audio={audio.current}
        />
      )}
      {view === "results" && (
        <MatchOutcome
          key={started}
          match={match}
          owner="red"
          isHost
          statistics={{ maxPayout: 7500, series: {} }}
          onReturnToWaiting={() => setView("standings")}
          onRematch={() => change("standings")}
          onReturnToSettings={() => setView("standings")}
          onVictory={() => undefined}
        />
      )}
    </main>
  );
}
