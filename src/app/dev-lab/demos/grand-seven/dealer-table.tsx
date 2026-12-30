import { useEffect, useRef, useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { GrandSevenTableScene } from "../../../../games/grand-seven/scene/table-scene.ts";
import { OWNERS, sampleState, type Owner } from "./sample.ts";
import "../../../../styles/grand-seven-stage.css";

/** 「卓」の確認画面。卓、山札、チップトレー、視点の切り替えと、描画の回数を確かめる。 */
export default function DealerTableDemo() {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GrandSevenTableScene | null>(null);
  const [seat, setSeat] = useState<Owner | null>(null);
  const [ready, setReady] = useState(false);
  const [report, setReport] = useState("読み込み中");

  useEffect(() => {
    const table = new GrandSevenTableScene(host.current!);
    scene.current = table;
    void table.ready.then(
      () => scene.current === table && setReady(true),
      () => setReport("3D画面を作れませんでした"),
    );
    const timer = setInterval(() => {
      const { calls, triangles, frameMs } = table.stats();
      if (calls)
        setReport(
          `Draw Call ${calls} / 三角形 ${triangles.toLocaleString()} / 1回の描画(CPU) ${frameMs.toFixed(1)}ms`,
        );
    }, 500);
    return () => {
      clearInterval(timer);
      scene.current = null;
      setReady(false);
      table.dispose();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const state = sampleState();
    scene.current?.setView(
      seat ? { ...state, phase: "turn", me: seat, active: seat } : { ...state, active: null },
    );
  }, [ready, seat]);

  return (
    <>
      <LabControls>
        <button type="button" data-lab-play onClick={() => setSeat(null)}>
          全体
        </button>
        {OWNERS.map((owner, i) => (
          <button key={owner} type="button" data-lab-play onClick={() => setSeat(owner)}>
            席{i + 1}
          </button>
        ))}
      </LabControls>
      <main style={{ position: "relative", height: "100dvh", overflow: "hidden" }}>
        <div ref={host} className="grand-seven-canvas" />
        <p
          data-testid="grand-seven-stats"
          style={{ position: "absolute", left: 16, bottom: 8, margin: 0, color: "#f4e7c8" }}
        >
          {report}
        </p>
      </main>
    </>
  );
}
