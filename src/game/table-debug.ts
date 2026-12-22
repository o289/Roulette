import type { ChipOwner } from "./state/chip-model.ts";
import type { IntegratedTableScene, TableFocus } from "./scene/integrated-scene.ts";

/** 描画の計測値(画面の大きさ、描画回数、FPS など)。 */
export type TableMetrics = ReturnType<IntegratedTableScene["getMetrics"]>;

/** devlab の画面が、表示と、ボタンの有効・無効を決めるための、卓の現在の状態。 */
export type TableDebugSnapshot = {
  /** 試合結果の表示中は、開発用のパネルを出さない。 */
  hidden: boolean;
  /** BET受付中。 */
  open: boolean;
  /** 受付終了の演出中。 */
  closing: boolean;
  /** チップをドラッグ中。 */
  dragging: boolean;
  status: string;
  result: number | null;
  /** 盤面に置かれたチップの数。 */
  committedChips: number;
  /** 演出を試せる状態(受付中で、BETも選択中のチップもなく、ホイールが静止している)。 */
  canPreview: boolean;
  focus: TableFocus;
  owner: ChipOwner;
};

/** 背景・照明・霧などの見た目の操作。ゲームの結果には関わらない。 */
export type TableEnvironmentApi = {
  setBackgroundVisible(enabled: boolean): void;
  setVipVisible(enabled: boolean): void;
  setCasinoFloorVisible(enabled: boolean): void;
  setBackgroundLighting(enabled: boolean, brightness: number): void;
  setTableLighting(brightness: number): void;
  setBackgroundFog(enabled: boolean, strength: number): void;
  setBackgroundWireframe(enabled: boolean): void;
};

/**
 * 統合テーブルの「デバッグ用の入口」。devlab(開発パネル)だけが受け取る。
 * シーンの操作と状態の読み取りだけを持ち、**結果(出目、勝敗、配当額)を指定する関数は持たない**。
 */
export type TableDebugApi = {
  subscribe(listener: () => void): () => void;
  getSnapshot(): TableDebugSnapshot;
  getMetrics(): TableMetrics | undefined;
  /** 受付終了の演出を、試す。 */
  previewBetClose(): void;
  /** 配当の演出を、試す(フェーズCまでは、現在のサンプルのBETで再生する)。 */
  previewSettlement(): void;
  /** コインなしで、ドリーの動きだけを試す。 */
  previewDolly(): void;
  captureImage(): void;
  setBoardOverlay(enabled: boolean): void;
  selectFocus(focus: TableFocus): void;
  environment: TableEnvironmentApi;
  /** 画面側のラウンド(通信なし)の操作。フェーズC(通信なしのラウンドの除去)で、まとめて削除する。 */
  local: {
    spin(): void;
    reset(): void;
    setOwner(owner: ChipOwner): void;
  };
};

export const INITIAL_TABLE_DEBUG_SNAPSHOT: TableDebugSnapshot = {
  hidden: false,
  open: true,
  closing: false,
  dragging: false,
  status: "読込中",
  result: null,
  committedChips: 0,
  canPreview: false,
  focus: "table",
  owner: "red",
};

/** 卓の状態を、devlab の画面へ知らせるための入れ物。値が変わったときだけ、購読者へ通知する。 */
export function createTableDebugStore() {
  let snapshot = INITIAL_TABLE_DEBUG_SNAPSHOT;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    publish(next: TableDebugSnapshot) {
      const keys = Object.keys(next) as (keyof TableDebugSnapshot)[];
      if (keys.every((key) => snapshot[key] === next[key])) return;
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}
