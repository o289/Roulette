import { useEffect, useRef, useState } from "react";
import { SplenderTableScene } from "./table-scene.ts";
import { sampleTableAssets, type TableMarketData } from "./table-market.ts";
import type { SplenderArea } from "./splender-area.ts";

/** 専用対戦接続を持たずに卓アセットを初期化する表示領域。 */
export function SplenderTableDisplay({
  initial,
  onStatus,
  area,
}: {
  initial: TableMarketData;
  onStatus(status: "loading" | "ready" | "error"): void;
  area?: SplenderArea;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    if (!host.current) return;
    let alive = true;
    let scene: SplenderTableScene;
    try {
      scene = new SplenderTableScene(
        host.current,
        initial,
        () => {},
        () => {},
        true,
        true,
        area,
      );
    } catch {
      setStatus("error");
      onStatus("error");
      return;
    }
    void scene.ready
      .then(() => {
        if (alive) {
          setStatus("ready");
          onStatus("ready");
        }
      })
      .catch(() => {
        if (alive) {
          setStatus("error");
          onStatus("error");
        }
      });
    return () => {
      alive = false;
      scene.dispose();
    };
  }, [initial, onStatus, area]);
  return (
    <div
      className="splender-table-stage"
      data-scene-status={status}
      ref={host}
      aria-label="SPLENDER卓の3D表示"
    />
  );
}

export const EMPTY_SPLENDER_TABLE_MARKET = sampleTableAssets();
