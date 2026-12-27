import { useEffect, useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import {
  ENTRANCE_NOTE,
  WebglErrorScreen,
  type WebglErrorKind,
} from "../../../../game/presentation/webgl-error/webgl-error.tsx";
import "../../../../styles/entry.css";

const SHOWN = [
  ["unavailable", "表示できない時"],
  ["interrupted", "中断した時"],
  ["entrance", "入口の一言"],
] as const;

/** 3D画面のエラー案内を確認する。画面全体を止めるので、数秒で自動的に消す。 */
export default function WebglErrorDemo() {
  const [shown, setShown] = useState<WebglErrorKind | "entrance">();
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(undefined), 5_000);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return (
    <>
      <LabControls>
        {SHOWN.map(([kind, label]) => (
          <button key={kind} type="button" data-lab-play onClick={() => setShown(kind)}>
            {label}を5秒間表示
          </button>
        ))}
      </LabControls>
      <main>
        {shown === "entrance" ? (
          <div style={{ position: "fixed", inset: 0, background: "#0b0806" }}>
            <p className="casino-entry-note">{ENTRANCE_NOTE}</p>
          </div>
        ) : (
          shown && <WebglErrorScreen key={shown} kind={shown} />
        )}
      </main>
    </>
  );
}
