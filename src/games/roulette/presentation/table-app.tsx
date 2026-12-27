import { useEffect, useRef, useState } from "react";
import { TABLE_ANCHORS, TABLE_SIZE } from "../../common/scene/table-model.ts";
import { TableDemoScene } from "../scene/table-scene.ts";
import { LabControls } from "../../common/presentation/lab-controls.tsx";

export function TableDemo() {
  const host = useRef<HTMLDivElement>(null),
    scene = useRef<TableDemoScene | null>(null);
  const [overhead, setOverhead] = useState(false);
  useEffect(() => {
    if (!host.current) return;
    const demo = new TableDemoScene(host.current);
    scene.current = demo;
    return () => {
      demo.dispose();
      scene.current = null;
    };
  }, []);
  const toggleCamera = () => {
    const next = !overhead;
    setOverhead(next);
    scene.current?.setCamera(next ? "overhead" : "oblique");
  };
  return (
    <main className="table-demo">
      <div className="table-scene" ref={host} aria-label="カジノテーブル3Dモデル" />
      <div className="table-vignette" />
      <header className="table-topbar">
        <div className="brand">
          <span className="brand-mark">✦</span>
          <span>
            MAISON <i>DU</i> JEU
          </span>
        </div>
        <div className="table-tag">
          <span className="live-dot" /> TABLE DESIGN <span className="tag-sep">/</span> STANDALONE
          VIEW
        </div>
        <div className="table-size">
          {TABLE_SIZE.width.toFixed(2)} × {TABLE_SIZE.depth.toFixed(2)} m
        </div>
      </header>
      <section className="table-title">
        <div className="eyebrow">CRAFTED WALNUT · DEEP GREEN FELT</div>
        <h1>ルーレットテーブル</h1>
      </section>
      <div className="table-anchor-readout">
        <span>
          WHEEL <b>{(TABLE_ANCHORS.wheel.radius * 2 * 1000) | 0} mm</b>
        </span>
        <i>·</i>
        <span>
          PLAYING SURFACE <b>y = 0</b>
        </span>
      </div>
      <LabControls>
        <footer className="table-controls">
          <span className="table-hint">
            {overhead ? "平面レイアウト確認" : "ウォールナットと革張りの仕上げ"}
          </span>
          <div className="table-actions">
            <button onClick={toggleCamera}>{overhead ? "斜めから見る" : "真上から見る"}</button>
            <button onClick={() => scene.current?.captureImage()}>描画を保存</button>
          </div>
        </footer>
      </LabControls>
      <LabControls>
        <aside className="dev-panel table-dev-panel">
          <div className="dev-title">
            <span className="dev-dot" /> TABLE LAB <span className="dev-sub">DEV ONLY</span>
          </div>
          <div className="dev-readout">
            <span>幅 × 奥行き</span>
            <b>
              {TABLE_SIZE.width.toFixed(2)} × {TABLE_SIZE.depth.toFixed(2)} <i>m</i>
            </b>
          </div>
          <div className="dev-readout">
            <span>フェルト面</span>
            <b>
              y = 0.00 <i>m</i>
            </b>
          </div>
          <div className="dev-readout">
            <span>チップトレイ</span>
            <b>
              6 <i>区画 × 2</i>
            </b>
          </div>
          <small>dealer and player tray anchors kept separate</small>
        </aside>
      </LabControls>
    </main>
  );
}
