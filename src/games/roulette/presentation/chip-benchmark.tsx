import { useEffect, useRef, useState } from "react";
import { ChipBenchmarkScene, type ChipBenchmarkMetrics } from "./chip-benchmark-scene.ts";
import { LabControls } from "../../common/presentation/lab-controls.tsx";
const COUNTS = [1, 50, 100, 500, 1000] as const;
export function ChipBenchmark() {
  const host = useRef<HTMLDivElement>(null),
    scene = useRef<ChipBenchmarkScene | null>(null);
  const [count, setCount] = useState(1);
  const [metrics, setMetrics] = useState<ChipBenchmarkMetrics | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const value = new ChipBenchmarkScene(host.current, setMetrics);
    scene.current = value;
    value.setCount(count);
    return () => {
      value.dispose();
      scene.current = null;
    };
  }, []);
  return (
    <main className="chip-benchmark">
      <header>
        <span>DEV ONLY / CHIP RENDER CONTRACT</span>
        <h1>コイン描画ベンチ</h1>
        <p>GLB共有・積層性能検証</p>
      </header>
      <div className="chip-benchmark-stage" ref={host} aria-label="チップ描画ベンチマーク" />
      <LabControls>
        <section className="chip-benchmark-controls">
          <div>
            {COUNTS.map((value) => (
              <button
                key={value}
                className={value === count ? "active" : ""}
                onClick={() => {
                  setCount(value);
                  scene.current?.setCount(value);
                  // 枚数が変わる時は、前の枚数の計測値を捨てる。
                  if (value === count) return;
                  setMetrics(null);
                  scene.current?.resetSamples();
                }}
              >
                {value}枚
              </button>
            ))}
          </div>
          <button onClick={() => scene.current?.resetSamples()}>計測リセット</button>
        </section>
      </LabControls>
      <section className="chip-benchmark-readout" aria-live="polite">
        <div>
          <span>対象</span>
          <b>{count} 枚</b>
        </div>
        <div>
          <span>FPS / p95</span>
          <b>{metrics ? `${metrics.fps.toFixed(1)} / ${metrics.p95.toFixed(1)} ms` : "計測中"}</b>
        </div>
        <div>
          <span>ドローコール</span>
          <b>{metrics?.drawCalls ?? "—"}</b>
        </div>
        <div>
          <span>Triangles</span>
          <b>{metrics?.triangles.toLocaleString() ?? "—"}</b>
        </div>
        <div>
          <span>DPR</span>
          <b>{metrics?.dpr.toFixed(2) ?? "—"}</b>
        </div>
        <div>
          <span>解像度</span>
          <b>{metrics ? `${metrics.width} × ${metrics.height}` : "—"}</b>
        </div>
      </section>
      <p>Chromeネイティブ / 同一視点で各枚数を選択。結果は画面と支援技術から読めます。</p>
    </main>
  );
}
