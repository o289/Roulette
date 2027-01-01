import { useEffect, useState, useSyncExternalStore } from "react";
import { LabControls } from "../../games/common/presentation/lab-controls.tsx";
import { ChipExchangeDialog } from "../../games/common/presentation/chip-exchange-dialog.tsx";
import { chipValue, quoteExchange } from "../../../shared/games/common/state/chip-exchange.ts";
import type { ChipCounts } from "../../../shared/games/common/state/player-chip-wallet.ts";
import type { TableFocus } from "../../games/roulette/scene/integrated-scene.ts";
import type { TableDebugApi, TableMetrics } from "../../games/roulette/table-debug.ts";
import type { LocalRoom } from "../../network/local-room.ts";
import { LocalIntegratedTable } from "./local-table.tsx";
import { playSampleRound } from "./sample-round.ts";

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
 * ブラウザの中だけで動く卓(本番と同じサーバーコア)につないで、本番と同じ `IntegratedTableDemo` を開く。
 * 演出の再生は、本番と同じコマンド(BETを置く、ラウンドを始める)を卓へ送って行い、出目はコアが決める。
 * シーンの操作(描画の調整など)は、卓から渡される「デバッグ用の入口」(`TableDebugApi`)を通す。
 */
export default function RouletteTableLab({ background = false }: { background?: boolean }) {
  const [api, setApi] = useState<TableDebugApi | null>(null);
  const [room, setRoom] = useState<LocalRoom | null>(null);
  return (
    <>
      <LocalIntegratedTable onDebugApi={setApi} onRoom={setRoom} />
      {api && room && <TablePanel api={api} room={room} />}
      {api && background && <BackgroundPanel api={api} />}
    </>
  );
}

/** 演出の再生と、描画の計測。 */
function TablePanel({ api, room }: { api: TableDebugApi; room: LocalRoom }) {
  const view = useSyncExternalStore(api.subscribe, api.getSnapshot);
  const state = useSyncExternalStore(room.subscribeState, room.state);
  const [metrics, setMetrics] = useState(NO_METRICS);
  const [overlay, setOverlay] = useState(false);
  const [exchanging, setExchanging] = useState(false);
  const [npcBetting, setNpcBetting] = useState(false);
  useEffect(() => {
    if (!npcBetting) return;
    const timer = window.setTimeout(() => setNpcBetting(false), 2200);
    return () => window.clearTimeout(timer);
  }, [npcBetting]);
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
  if (view.hidden) return null;
  const phase = state?.round.phase;
  const number = state && "number" in state.round ? state.round.number : undefined;
  // ラウンドを始められるのは、BET受付中で、まだ誰もBETを置いていないとき。
  const idle = view.ready && phase === "open" && state?.bets.length === 0;

  return (
    <>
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
            <b>{state?.bets.length ?? 0}</b>
          </div>
          <div className="dev-readout">
            <span>round / result</span>
            <b>
              {phase ?? "—"} / {number ?? "—"}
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
                aria-pressed={view.focus === focus}
                onClick={() => api.selectFocus(focus)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            data-lab-play
            type="button"
            disabled={!view.ready || !view.open || phase !== "open"}
            onClick={api.previewBetClose}
          >
            受付終了演出を試す
          </button>
          <button
            data-lab-play
            type="button"
            disabled={!idle}
            onClick={() => {
              api.unlockAudio();
              playSampleRound(room);
            }}
          >
            配当演出を試す
          </button>
          <button
            data-lab-play
            type="button"
            disabled={!idle}
            onClick={() => {
              api.unlockAudio();
              room.send({ type: "start" });
            }}
          >
            コインなしのドリーを試す
          </button>
          <button data-lab-play type="button" onClick={() => setExchanging(true)}>
            両替
          </button>
          <button
            data-lab-play
            type="button"
            disabled={!view.ready || !view.open || phase !== "open" || npcBetting}
            onClick={() => {
              setNpcBetting(true);
              api.previewNpcBet();
            }}
          >
            NPCのBET
          </button>
          <button type="button" onClick={api.captureImage}>
            描画を保存
          </button>
        </aside>
      </LabControls>
      {/* 両替の画面は、パネルを閉じても見えるように、パネルの外に出す。 */}
      {exchanging && <ExchangePreview onClose={() => setExchanging(false)} />}
    </>
  );
}

/** 本番の両替の画面を、サンプルの保有コインで開く(卓の保有コインは変わらない)。 */
function ExchangePreview({ onClose }: { onClose: () => void }) {
  const [held, setHeld] = useState<ChipCounts>({
    2.5: 0,
    5: 10,
    10: 10,
    25: 10,
    100: 10,
    500: 5,
    1000: 5,
  });
  return (
    <ChipExchangeDialog
      owner="red"
      held={held}
      selection={[]}
      assets={chipValue(held)}
      pending={false}
      onExchange={({ from, to, count }) => {
        const quote = quoteExchange(held, from, to, count);
        if (quote) setHeld(quote.held);
        return !!quote;
      }}
      onDismiss={onClose}
    />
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
