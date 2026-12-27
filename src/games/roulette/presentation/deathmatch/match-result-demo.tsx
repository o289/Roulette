import { useEffect, useRef, useState } from "react";
import { LabControls } from "../../../common/presentation/lab-controls.tsx";
import type {
  DeathmatchState,
  DeathmatchStatistics,
} from "../../../../../shared/games/roulette/public-room-state.ts";
import type { ChipOwner } from "../../../../../shared/games/common/state/chip-model.ts";
import { LocalIntegratedTable } from "../../../../app/dev-lab/local-table.tsx";
import { unlockBetCloseAudio } from "../../../common/presentation/no-more-bets.tsx";

const record = { confirmed: true, stake: 0, autoBet: 0 };
const players = {
  red: { ...record, eliminated: false, assets: 8250, totalBet: 3250 },
  blue: { ...record, eliminated: true, assets: 450, totalBet: 4200 },
  green: { ...record, eliminated: true, assets: 300, totalBet: 4800 },
};
const statistics: DeathmatchStatistics = {
  maxPayout: 4500,
  series: {
    red: [5000, 4750, 6250, 6750, 8250].map((assets, round) => ({ round, assets })),
    blue: [5000, 4750, 5250, 2450, 450].map((assets, round) => ({ round, assets })),
    green: [5000, 5850, 4300, 300].map((assets, round) => ({ round, assets })),
  },
};

export default function MatchResultDemo() {
  const audio = useRef<AudioContext | null>(null);
  const [view, setView] = useState<{ owner: ChipOwner; match: DeathmatchState }>();
  const [returned, setReturned] = useState(false);
  const [sound, setSound] = useState(true);
  const [volume, setVolume] = useState(0.35);
  const [guest, setGuest] = useState(false);

  useEffect(
    () => () => {
      void audio.current?.close().catch(() => {});
      audio.current = null;
    },
    [],
  );

  function preview(owner: ChipOwner, draw = false) {
    if (sound) audio.current = unlockBetCloseAudio(audio.current);
    setReturned(false);
    setView({
      owner,
      match: {
        players,
        finishedAt: Date.now(),
        roundNumber: 4,
        minimumBet: 1000,
        nextMinimumBet: 1250,
        endsAt: null,
        result: draw
          ? { kind: "draw", winners: ["red", "blue"] }
          : { kind: "win", winners: ["red"] },
      },
    });
  }

  return (
    <>
      <LocalIntegratedTable
        outcomePreview={
          view
            ? {
                ...view,
                statistics,
                isHost: !guest,
                audio: sound ? audio.current : null,
                volume,
                onReturnToWaiting: () => {
                  setView(undefined);
                  setReturned(true);
                },
              }
            : undefined
        }
      />
      {!view && (
        <LabControls>
          <div className="match-demo-tools">
            <button data-lab-play onClick={() => preview("red")}>
              勝利演出
            </button>
            <button data-lab-play onClick={() => preview("blue")}>
              敗北演出
            </button>
            <button data-lab-play onClick={() => preview("red", true)}>
              引き分け結果
            </button>
            <label>
              <input
                type="checkbox"
                checked={guest}
                onChange={(event) => setGuest(event.target.checked)}
              />
              ゲストの表示
            </label>
            <label>
              <input
                type="checkbox"
                checked={sound}
                onChange={(event) => setSound(event.target.checked)}
              />
              効果音
            </label>
            <label>
              音量{" "}
              <input
                type="range"
                min="0"
                max="1"
                step=".05"
                value={volume}
                onChange={(event) => setVolume(Number(event.target.value))}
              />
            </label>
            {returned && <span role="status">ロビーへの遷移を確認しました</span>}
          </div>
        </LabControls>
      )}
    </>
  );
}
