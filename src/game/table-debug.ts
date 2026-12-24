import type { IntegratedTableScene, TableFocus } from "./scene/integrated-scene.ts";

/** 描画の計測値(画面の大きさ、描画回数、FPS など)。 */
export type TableMetrics = ReturnType<IntegratedTableScene["getMetrics"]>;

/** devlab の画面が、表示と、ボタンの有効・無効を決めるための、卓の画面の状態。 */
export type TableDebugSnapshot = {
  /** 3Dシーンの準備が終わっている。終わるまでは、演出を試せない。 */
  ready: boolean;
  /** 試合結果の表示中は、開発用のパネルを出さない。 */
  hidden: boolean;
  /** BET受付中の表示(受付終了の演出中でない)。 */
  open: boolean;
  /** 受付終了の演出中。 */
  closing: boolean;
  focus: TableFocus;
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
 * BETを置く、ラウンドを始めるなどの操作は、本番と同じコマンドを、ブラウザ内の卓へ送って行う。
 */
export type TableDebugApi = {
  subscribe(listener: () => void): () => void;
  getSnapshot(): TableDebugSnapshot;
  getMetrics(): TableMetrics | undefined;
  /** 受付終了の演出だけを再生する。終わると、BET受付の状態へ戻る。 */
  previewBetClose(): void;
  /** NPC がチップを置く動きだけを再生する(表示だけ。BETの台帳は変わらない)。 */
  previewNpcBet(): void;
  /** 効果音を鳴らせる状態にする。ブラウザは、ユーザーの操作の中でしか、音を許可しない。 */
  unlockAudio(): void;
  captureImage(): void;
  setBoardOverlay(enabled: boolean): void;
  selectFocus(focus: TableFocus): void;
  environment: TableEnvironmentApi;
};

export const INITIAL_TABLE_DEBUG_SNAPSHOT: TableDebugSnapshot = {
  ready: false,
  hidden: false,
  open: true,
  closing: false,
  focus: "table",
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
