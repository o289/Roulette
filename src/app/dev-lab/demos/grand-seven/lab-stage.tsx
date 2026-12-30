import { useEffect, useRef, useState } from "react";
import type { GrandSevenPublicState } from "../../../../../shared/games/grand-seven/protocol.ts";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { unlockBetCloseAudio } from "../../../../games/common/presentation/no-more-bets.tsx";
import { GrandSevenStage } from "../../../../games/grand-seven/presentation/grand-seven-stage.tsx";
import { useRoomAudio } from "../../../../games/grand-seven/sound/use-room-audio.ts";
import { resetServerClock, serverNow, syncServerClock } from "../../../../network/server-clock.ts";
import { sampleState, type Scenario } from "./sample.ts";

/** 停止と速さの変更は、サーバーの時計の代わりの時刻を進めて行う(本番の部品はそのまま使う)。 */
function useLabClock(speed: number) {
  useEffect(() => {
    let time = serverNow();
    let last = Date.now();
    let frame = 0;
    const tick = () => {
      const now = Date.now();
      time += (now - last) * speed;
      last = now;
      syncServerClock(time, now);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [speed]);
  useEffect(() => resetServerClock, []);
}

/** 本番の `GrandSevenStage` に、見本の出来事を流す。 */
export function LabStage({
  title,
  scenarios,
}: {
  title: string;
  scenarios: Record<string, () => Scenario>;
}) {
  const [state, setState] = useState<GrandSevenPublicState>(sampleState);
  const [speed, setSpeed] = useState(1);
  const [ownView, setOwnView] = useState(false);
  const [status, setStatus] = useState("読み込み中");
  const last = useRef("");
  const seq = useRef(0);
  useLabClock(speed);
  const audio = useRoomAudio();

  /** `passed` は、出来事がすでに過ぎた時間(大きくすると最後の形になる)。 */
  const run = async (name: string, passed = 0, own = ownView) => {
    const make = scenarios[name];
    if (!make) return;
    // 最初の1回は、音が使えるようになるのを待ってから出来事を流す。
    audio.current = unlockBetCloseAudio(audio.current);
    if (audio.current?.state === "suspended") await audio.current.resume().catch(() => {});
    last.current = name;
    const { state: next, event } = make();
    if (own && event.type === "draw" && event.to !== "dealer") {
      next.me = next.active = event.to;
    }
    seq.current += 1;
    setState({ ...next, step: { seq: seq.current, startedAt: serverNow() - passed, event } });
  };

  return (
    <>
      <LabControls>
        {Object.keys(scenarios).map((name) => (
          <button key={name} type="button" data-lab-play onClick={() => void run(name)}>
            {name}
          </button>
        ))}
        <button type="button" onClick={() => void run(last.current)}>
          再再生
        </button>
        {(
          [
            [0, "停止"],
            [0.25, "速さ 1/4"],
            [1, "再生(等速)"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={speed === value}
            onClick={() => setSpeed(value)}
          >
            {label}
          </button>
        ))}
        <button type="button" onClick={() => void run(last.current, 60_000)}>
          最後の形(動きを減らす設定と同じ置き方)
        </button>
        <label>
          <input type="checkbox" checked={ownView} onChange={(e) => setOwnView(e.target.checked)} />
          引いた席の視点
        </label>
      </LabControls>
      <main style={{ position: "relative", height: "100dvh" }} aria-label={title}>
        <GrandSevenStage
          state={state}
          audio={audio}
          onSeatAnchors={() => {}}
          onReady={() => setStatus("")}
          onFailure={() => setStatus("3D画面を作れませんでした")}
        />
        {status && (
          <p role="status" style={{ position: "absolute", left: 16, top: 8, color: "#f4e7c8" }}>
            {status}
          </p>
        )}
      </main>
    </>
  );
}
