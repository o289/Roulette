import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { NpcRoster } from "../../../shared/games/common/npc.ts";
import type { IntegratedTableScene, TableFocus } from "../scene/integrated-scene.ts";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import { createTableDebugStore, type TableDebugApi } from "../table-debug.ts";

/**
 * 開発パネル(devlab)へ、卓を操作する入口を渡し、卓の状態を知らせる。開発時だけ、`onDebugApi` を渡された場合に作る。
 * 渡すのはシーンの操作と状態の読み取りだけで、結果(出目、勝敗、配当額)を指定する関数は持たない。
 *
 * 使う部品:
 * - createTableDebugStore: 開発パネルが読む、卓の状態の置き場所を作る
 */
export function useTableDebug({
  scene,
  bets,
  onDebugApi,
  actions,
  snapshot,
}: {
  scene: RefObject<IntegratedTableScene | null>;
  bets: readonly PlacedBetChip[];
  onDebugApi?: (api: TableDebugApi | null) => void;
  actions: {
    previewBetClose(): void;
    unlockAudio(): void;
    selectFocus(focus: TableFocus): void;
  };
  snapshot: {
    ready: boolean;
    hidden: boolean;
    open: boolean;
    closing: boolean;
    focus: TableFocus;
  };
}) {
  const debugStore = useMemo(createTableDebugStore, []);
  const debugActions = useRef<(typeof actions & { previewNpcBet(): void }) | null>(null);
  const npcPreview = useRef({ round: 0, timer: 0, bets });
  npcPreview.current.bets = bets;
  useEffect(() => () => window.clearTimeout(npcPreview.current.timer), []);
  /** NPC がチップを置く動きを、サンプルのチップで見せて、元の表示へ戻す。 */
  const previewNpcBet = () => {
    const preview = npcPreview.current;
    window.clearTimeout(preview.timer);
    // 本番のラウンド番号と重ならない番号を使い、毎回、置く前の状態から始める。
    const roster: NpcRoster = { blue: { number: 1, preference: "random" } };
    const round = { id: --preview.round, roster };
    const sample = [17, 0, 32].map((number) => ({
      id: `npc-preview-${-preview.round}-${number}`,
      batchId: `npc-preview-${-preview.round}`,
      owner: "blue" as const,
      betId: `straight:${number}`,
      amount: 100 as const,
    }));
    scene.current?.setBets([], round);
    scene.current?.setBets(sample, round);
    preview.timer = window.setTimeout(() => scene.current?.setBets(preview.bets), 2000);
  };
  debugActions.current = { ...actions, previewNpcBet };
  useEffect(() => {
    if (!import.meta.env.DEV || !onDebugApi) return;
    const current = () => debugActions.current;
    onDebugApi({
      subscribe: debugStore.subscribe,
      getSnapshot: debugStore.getSnapshot,
      getMetrics: () => scene.current?.getMetrics(),
      previewBetClose: () => current()?.previewBetClose(),
      previewNpcBet: () => current()?.previewNpcBet(),
      unlockAudio: () => current()?.unlockAudio(),
      captureImage: () => scene.current?.captureImage(),
      setBoardOverlay: (enabled) => scene.current?.setBoardDebug(enabled),
      selectFocus: (next) => current()?.selectFocus(next),
      environment: {
        setBackgroundVisible: (enabled) => scene.current?.setBackgroundVisible(enabled),
        setVipVisible: (enabled) => scene.current?.setVipVisible(enabled),
        setCasinoFloorVisible: (enabled) => scene.current?.setCasinoFloorVisible(enabled),
        setBackgroundLighting: (enabled, brightness) =>
          scene.current?.setBackgroundLighting(enabled, brightness),
        setTableLighting: (brightness) => scene.current?.setTableLighting(brightness),
        setBackgroundFog: (enabled, strength) => scene.current?.setBackgroundFog(enabled, strength),
        setBackgroundWireframe: (enabled) => scene.current?.setBackgroundWireframe(enabled),
      },
    });
    return () => onDebugApi(null);
  }, [onDebugApi, debugStore]);
  const { ready, hidden, open, closing, focus } = snapshot;
  useEffect(() => {
    debugStore.publish({ ready, hidden, open, closing, focus });
  }, [debugStore, ready, hidden, open, closing, focus]);
}
