import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { CasinoGameId } from "../../../shared/casino-games.ts";

export type LabDemo = { label: string; View: LazyExoticComponent<ComponentType> };
export type LabGroup = { id: CasinoGameId | "other"; label: string; demos: readonly LabDemo[] };

const integratedTable = (backgroundDebug = false) =>
  lazy(() =>
    import("../../game/GameView.tsx").then(({ IntegratedTableDemo }) => ({
      default: () => <IntegratedTableDemo backgroundDebug={backgroundDebug} debugPreviews={null} />,
    })),
  );

const roulette: LabGroup = {
  id: "roulette",
  label: "ROULETTE",
  demos: [
    { label: "統合テーブル", View: integratedTable() },
    {
      label: "ホイール",
      View: lazy(() =>
        import("../../game/presentation/roulette-app.tsx").then(({ RouletteApp }) => ({
          default: () => <RouletteApp profile />,
        })),
      ),
    },
    {
      label: "BETボード",
      View: lazy(() =>
        import("../../game/board/board-app.tsx").then(({ BoardDemo }) => ({ default: BoardDemo })),
      ),
    },
    {
      label: "コイン",
      View: lazy(() =>
        import("../../game/presentation/chip-app.tsx").then(({ ChipDemo }) => ({
          default: ChipDemo,
        })),
      ),
    },
    {
      label: "テーブル",
      View: lazy(() =>
        import("../../game/presentation/table-app.tsx").then(({ TableDemo }) => ({
          default: TableDemo,
        })),
      ),
    },
    {
      label: "コイン描画計測",
      View: lazy(() =>
        import("../../game/presentation/chip-benchmark.tsx").then(({ ChipBenchmark }) => ({
          default: ChipBenchmark,
        })),
      ),
    },
    {
      label: "当選数字演出",
      View: lazy(() =>
        import("../../game/presentation/result-reveal.tsx").then(({ ResultReveal }) => ({
          default: () => <ResultReveal number={0} demo />,
        })),
      ),
    },
  ],
};

const splender: LabGroup = {
  id: "splender-roulette",
  label: "SPLENDER ROULETTE",
  demos: [
    {
      label: "専用室",
      View: lazy(() => import("../../game/splender-roulette/splender-room-demo.tsx")),
    },
    {
      label: "専用卓",
      View: lazy(() => import("../../game/splender-roulette/table-demo.tsx")),
    },
    {
      label: "貴族タイル",
      View: lazy(() => import("../../game/splender-roulette/noble-demo.tsx")),
    },
    { label: "カード", View: lazy(() => import("../../game/splender-roulette/card-demo.tsx")) },
    {
      label: "宝石チップ",
      View: lazy(() => import("../../game/splender-roulette/gem-demo.tsx")),
    },
  ],
};

/** ゲームに属さない共通のデモと、まだゲームごとの形に移していないデモ。 */
const other: LabGroup = {
  id: "other",
  label: "その他",
  demos: [
    {
      label: "カジノフロア",
      View: lazy(() =>
        import("../../features/lobby/casino-floor-view.tsx").then(({ CasinoFloorDemo }) => ({
          default: CasinoFloorDemo,
        })),
      ),
    },
    { label: "カジノ背景", View: integratedTable(true) },
    {
      label: "ルール設定（ホスト）",
      View: lazy(() =>
        import("../../game/presentation/game-settings-demo.tsx").then(
          ({ default: SettingsDemo }) => ({
            default: () => <SettingsDemo participant={false} />,
          }),
        ),
      ),
    },
    {
      label: "ルール確認（参加者）",
      View: lazy(() =>
        import("../../game/presentation/game-settings-demo.tsx").then(
          ({ default: SettingsDemo }) => ({
            default: () => <SettingsDemo participant />,
          }),
        ),
      ),
    },
    {
      label: "デスマッチの試合結果",
      View: lazy(() => import("../../game/presentation/deathmatch/match-result-demo.tsx")),
    },
    {
      label: "JEWEL RACEの宝石演出",
      View: lazy(() => import("../../game/presentation/jewel-race/jewel-demo.tsx")),
    },
    {
      label: "TARGET RACEの目標資産額",
      View: lazy(() => import("../../game/presentation/target-race/target-race-demo.tsx")),
    },
    {
      label: "BLUFFの役職・投票演出",
      View: lazy(() => import("../../game/presentation/bluff/bluff-demo.tsx")),
    },
    {
      label: "SIMPLEの順位・試合結果",
      View: lazy(() => import("../../game/presentation/standings/ranked-demo.tsx")),
    },
    {
      label: "デスマッチの脱落演出",
      View: lazy(() => import("../../game/presentation/deathmatch/elimination-demo.tsx")),
    },
  ],
};

export const LAB_GROUPS: readonly LabGroup[] = [roulette, splender, other];
export const labGroup = (id: string | null) => LAB_GROUPS.find((group) => group.id === id);
