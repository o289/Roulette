import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { IntegratedTableDemo } from "../../game/GameView.tsx";
import { LabControls } from "../../game/presentation/lab-controls.tsx";
import type { TableFocus } from "../../game/scene/integrated-scene.ts";
import { CHIP_OWNERS, CHIP_PLAYER_NUMBERS, type ChipOwner } from "../../game/state/chip-model.ts";
import type { TableDebugApi, TableMetrics } from "../../game/table-debug.ts";

const CAMERA_FOCUS: readonly (readonly [TableFocus, string])[] = [
  ["table", "卓全体"],
  ["wheel", "ルーレット"],
  ["board", "ベット盤"],
  ["result", "結果"],
];
const BACKGROUND_CAMERA_FOCUS: readonly (readonly [TableFocus, string])[] = [
  ["table", "通常"],
  ["board", "BET"],
  ["wheel", "ルーレット"],
  ["result", "当選ポケット"],
  ["background", "背景全体"],
];
const NO_METRICS: TableMetrics = {
  cssWidth: 0,
  cssHeight: 0,
  pixelWidth: 0,
  pixelHeight: 0,
  dpr: 0,
  calls: 0,
  triangles: 0,
  fps: 0,
};

/**
 * ROULETTE の統合テーブルの開発用の画面。
 * 本番と同じ `IntegratedTableDemo` を開き、シーンの操作(演出の再生、描画の調整)は、
 * 卓から渡される「デバッグ用の入口」(`TableDebugApi`)を通して、ここにあるボタンから行う。
 */
export default function RouletteTableLab({ background = false }: { background?: boolean }) {
  const [api, setApi] = useState<TableDebugApi | null>(null);
  return (
    <>
      <IntegratedTableDemo onDebugApi={setApi} />
      {api && <TablePanel api={api} />}
      {api && background && <BackgroundPanel api={api} />}
    </>
  );
}

/** 演出の再生と、描画の計測。 */
function TablePanel({ api }: { api: TableDebugApi }) {
  const state = useSyncExternalStore(api.subscribe, api.getSnapshot);
  const [metrics, setMetrics] = useState(NO_METRICS);
  const [overlay, setOverlay] = useState(false);
  useEffect(() => {
    const read = () => setMetrics(api.getMetrics() ?? NO_METRICS);
    read();
    const timer = window.setInterval(read, 500);
    window.addEventListener("resize", read);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", read);
    };
  }, [api]);
  if (state.hidden) return null;

  return (
    <LabControls>
      <aside className="dev-panel integrated-debug">
        <div className="dev-title">
          <span className="dev-dot" /> INTEGRATED LAB · DEV
        </div>
        <div className="dev-readout">
          <span>CSS / px / DPR</span>
          <b>
            {metrics.cssWidth}×{metrics.cssHeight} / {metrics.pixelWidth}×{metrics.pixelHeight} /{" "}
            {Number(metrics.dpr.toFixed(2))}
          </b>
        </div>
        <div className="dev-readout">
          <span>draw calls / triangles / FPS</span>
          <b>
            {metrics.calls} / {metrics.triangles} / {metrics.fps}
          </b>
        </div>
        <div className="dev-readout">
          <span>committed chips</span>
          <b>{state.committedChips}</b>
        </div>
        <div className="dev-readout">
          <span>wheel / result</span>
          <b>
            {state.status} / {state.result ?? "—"}
          </b>
        </div>
        <label className="dev-readout">
          <span>bet overlay</span>
          <input
            type="checkbox"
            checked={overlay}
            onChange={(event) => {
              setOverlay(event.target.checked);
              api.setBoardOverlay(event.target.checked);
            }}
          />
        </label>
        <div role="group" aria-label="カメラ">
          {CAMERA_FOCUS.map(([focus, label]) => (
            <button
              key={focus}
              type="button"
              aria-pressed={state.focus === focus}
              onClick={() => api.selectFocus(focus)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" disabled={!state.open} onClick={api.previewBetClose}>
          受付終了演出を試す
        </button>
        <button type="button" disabled={!state.canPreview} onClick={api.previewSettlement}>
          配当演出を試す
        </button>
        <button type="button" disabled={!state.canPreview} onClick={api.previewDolly}>
          コインなしのドリーを試す
        </button>
        <button type="button" onClick={api.captureImage}>
          描画を保存
        </button>
        <LocalRound api={api} />
      </aside>
    </LabControls>
  );
}

/** 画面側のラウンド(通信なし)の操作。通信なしのラウンドを除去するフェーズで、まとめて削除する。 */
function LocalRound({ api }: { api: TableDebugApi }) {
  const state = useSyncExternalStore(api.subscribe, api.getSnapshot);
  return (
    <div className="integrated-debug-controls">
      <div className="integrated-colors">
        <i style={{ "--chip-color": CHIP_OWNERS[state.owner].color } as CSSProperties} />
        <select
          aria-label="プレイヤーのチップ色"
          value={state.owner}
          disabled={!state.open || state.dragging}
          onChange={(event) => api.local.setOwner(event.target.value as ChipOwner)}
        >
          {(Object.keys(CHIP_OWNERS) as ChipOwner[]).map((key) => (
            <option key={key} value={key}>
              Player {CHIP_PLAYER_NUMBERS[key]} · {CHIP_OWNERS[key].name}
            </option>
          ))}
        </select>
      </div>
      <div className="integrated-actions">
        <button
          type="button"
          onClick={api.local.spin}
          disabled={state.closing || state.status === "回転中"}
        >
          回転
        </button>
        <button type="button" onClick={api.local.reset} disabled={state.closing}>
          リセット
        </button>
      </div>
    </div>
  );
}

/** 背景・照明・霧の調整と、カメラの切り替え(「カジノ背景」)。 */
function BackgroundPanel({ api }: { api: TableDebugApi }) {
  const state = useSyncExternalStore(api.subscribe, api.getSnapshot);
  const { environment } = api;
  const [environmentVisible, setEnvironmentVisible] = useState(true),
    [vipVisible, setVipVisible] = useState(true),
    [farVisible, setFarVisible] = useState(true);
  const [backgroundLights, setBackgroundLights] = useState(true),
    [backgroundBrightness, setBackgroundBrightness] = useState(1),
    [tableBrightness, setTableBrightness] = useState(1);
  const [fogEnabled, setFogEnabled] = useState(false),
    [fogStrength, setFogStrength] = useState(0.04),
    [wireframe, setWireframe] = useState(false);
  useEffect(
    () => environment.setBackgroundVisible(environmentVisible),
    [environment, environmentVisible],
  );
  useEffect(() => environment.setVipVisible(vipVisible), [environment, vipVisible]);
  useEffect(() => environment.setCasinoFloorVisible(farVisible), [environment, farVisible]);
  useEffect(
    () => environment.setBackgroundLighting(backgroundLights, backgroundBrightness),
    [environment, backgroundLights, backgroundBrightness],
  );
  useEffect(() => environment.setTableLighting(tableBrightness), [environment, tableBrightness]);
  useEffect(
    () => environment.setBackgroundFog(fogEnabled, fogStrength),
    [environment, fogEnabled, fogStrength],
  );
  useEffect(() => environment.setBackgroundWireframe(wireframe), [environment, wireframe]);
  if (state.hidden) return null;

  return (
    <aside className="casino-background-panel">
      <strong>CASINO ENVIRONMENT LAB</strong>
      <label>
        <input
          type="checkbox"
          checked={environmentVisible}
          onChange={(event) => setEnvironmentVisible(event.target.checked)}
        />{" "}
        背景ON
      </label>
      <label>
        <input
          type="checkbox"
          checked={vipVisible}
          onChange={(event) => setVipVisible(event.target.checked)}
        />{" "}
        VIPエリア
      </label>
      <label>
        <input
          type="checkbox"
          checked={farVisible}
          onChange={(event) => setFarVisible(event.target.checked)}
        />{" "}
        大型カジノ遠景
      </label>
      <label>
        <input
          type="checkbox"
          checked={backgroundLights}
          onChange={(event) => setBackgroundLights(event.target.checked)}
        />{" "}
        背景照明
      </label>
      <label>
        背景明るさ{" "}
        <input
          type="range"
          min="0"
          max="2"
          step=".1"
          value={backgroundBrightness}
          onChange={(event) => setBackgroundBrightness(Number(event.target.value))}
        />
      </label>
      <label>
        テーブル明るさ{" "}
        <input
          type="range"
          min=".4"
          max="1.5"
          step=".05"
          value={tableBrightness}
          onChange={(event) => setTableBrightness(Number(event.target.value))}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={fogEnabled}
          onChange={(event) => setFogEnabled(event.target.checked)}
        />{" "}
        Fog
      </label>
      <label>
        Fog濃度{" "}
        <input
          type="range"
          min=".005"
          max=".1"
          step=".005"
          value={fogStrength}
          onChange={(event) => setFogStrength(Number(event.target.value))}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={wireframe}
          onChange={(event) => setWireframe(event.target.checked)}
        />{" "}
        Wireframe
      </label>
      <div className="casino-camera-buttons">
        {BACKGROUND_CAMERA_FOCUS.map(([focus, label]) => (
          <button key={focus} type="button" onClick={() => api.selectFocus(focus)}>
            {label}
          </button>
        ))}
      </div>
    </aside>
  );
}
