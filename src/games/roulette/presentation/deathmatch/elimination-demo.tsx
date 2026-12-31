import { useEffect, useRef, useState } from "react";
import { LabControls } from "../../../common/presentation/lab-controls.tsx";
import type {
  DeathmatchPlayer,
  DeathmatchState,
} from "../../../../../shared/games/roulette/public-room-state.ts";
import { ELIMINATION_MS, SHOWDOWN_MS } from "../../../../../shared/round-timing.ts";
import type { ChipOwner } from "../../../../../shared/games/common/state/chip-model.ts";
import { unlockBetCloseAudio } from "../../../common/presentation/no-more-bets.tsx";
import { EliminationOverlay, SpectatorPanel } from "./elimination.tsx";

const waiting: DeathmatchPlayer = {
  confirmed: false,
  eliminated: false,
  stake: 0,
  autoBet: 0,
  assets: 3850,
  totalBet: 2250,
};
const lost: DeathmatchPlayer = { ...waiting, eliminated: true, assets: 450 };

export default function EliminationDemo() {
  const counter = useRef(0);
  const audio = useRef<AudioContext | null>(null);
  const [view, setView] = useState<{ match: DeathmatchState; owner: ChipOwner }>();
  const [sound, setSound] = useState(true);
  const [volume, setVolume] = useState(0.3);
  const event = view?.match.elimination;
  useEffect(() => {
    if (!event) return;
    const timer = window.setTimeout(
      () =>
        setView(
          (current) =>
            current && {
              ...current,
              match: { ...current.match, elimination: undefined },
            },
        ),
      Math.max(0, event.endsAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [event]);
  useEffect(
    () => () => {
      void audio.current?.close().catch(() => {});
      audio.current = null;
    },
    [],
  );

  function preview(owner: ChipOwner, eliminated: readonly ChipOwner[], allOut = false) {
    if (sound) audio.current = unlockBetCloseAudio(audio.current);
    const startsAt = Date.now();
    const players: Partial<Record<ChipOwner, DeathmatchPlayer>> = allOut
      ? { red: lost, blue: { ...lost, assets: 200 } }
      : { red: waiting, blue: waiting, green: waiting, black: waiting };
    if (!allOut) for (const seat of eliminated) players[seat] = lost;
    setView({
      owner,
      match: {
        roundNumber: 4,
        minimumBet: 1000,
        nextMinimumBet: 1250,
        endsAt: null,
        players,
        result: allOut ? { kind: "win", winners: ["red"] } : null,
        elimination: {
          id: ++counter.current,
          startsAt,
          endsAt: startsAt + ELIMINATION_MS + (allOut ? SHOWDOWN_MS : 0),
          eliminated,
          survivors: allOut
            ? 0
            : Object.values(players).filter((player) => !player.eliminated).length,
        },
      },
    });
  }

  return (
    <main className="elimination-demo">
      <LabControls>
        <div className="elimination-demo-tools" inert={Boolean(event)}>
          <button data-lab-play onClick={() => preview("blue", ["blue"])}>
            脱落者本人
          </button>
          <button data-lab-play onClick={() => preview("red", ["blue"])}>
            生存プレイヤー
          </button>
          <button data-lab-play onClick={() => preview("red", ["blue", "green"])}>
            2人同時脱落
          </button>
          <button data-lab-play onClick={() => preview("red", ["blue", "green", "black"])}>
            3人同時脱落
          </button>
          <button data-lab-play onClick={() => preview("red", ["red", "blue"], true)}>
            全員脱落
          </button>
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
        </div>
      </LabControls>
      {view && !event && !view.match.result && view.match.players[view.owner]?.eliminated && (
        <SpectatorPanel match={view.match} />
      )}
      {view && event && (
        <EliminationOverlay
          key={event.id}
          match={view.match}
          event={event}
          owner={view.owner}
          audio={sound ? audio.current : null}
          volume={volume}
        />
      )}
    </main>
  );
}
