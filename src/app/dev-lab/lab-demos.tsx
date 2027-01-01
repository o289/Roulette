import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { LAB_CATALOG, type LabButtonLabel, type LabGroupId } from "./lab-catalog.ts";

type LabView = LazyExoticComponent<ComponentType>;
export type LabDemo = { label: string; View: LabView };
export type LabGroup = {
  id: LabGroupId;
  label: string;
  demos: readonly LabDemo[];
};
const rouletteScreen = (name: "WaitingRoomLab" | "SpectatorLab" | "MatchControlsLab") =>
  lazy(async () => ({
    default: (await import("./roulette-screens.tsx"))[name],
  }));

type Views = { [Id in LabGroupId]: Record<LabButtonLabel<Id>, LabView> };

const integratedTable = (background = false) =>
  lazy(() =>
    import("./roulette-table-lab.tsx").then(({ default: RouletteTableLab }) => ({
      default: () => <RouletteTableLab background={background} />,
    })),
  );

const VIEWS: Views = {
  roulette: {
    統合テーブル: integratedTable(),
    ホイール: lazy(() =>
      import("../../games/roulette/presentation/roulette-app.tsx").then(({ RouletteApp }) => ({
        default: () => <RouletteApp profile />,
      })),
    ),
    BETボード: lazy(() =>
      import("../../games/roulette/board/board-app.tsx").then(({ BoardDemo }) => ({
        default: BoardDemo,
      })),
    ),
    コイン: lazy(() =>
      import("../../games/roulette/presentation/chip-app.tsx").then(({ ChipDemo }) => ({
        default: ChipDemo,
      })),
    ),
    テーブル: lazy(() =>
      import("../../games/roulette/presentation/table-app.tsx").then(({ TableDemo }) => ({
        default: TableDemo,
      })),
    ),
    コイン描画計測: lazy(() =>
      import("../../games/roulette/presentation/chip-benchmark.tsx").then(({ ChipBenchmark }) => ({
        default: ChipBenchmark,
      })),
    ),
    当選数字演出: lazy(() =>
      import("../../games/common/presentation/result-reveal-demo.tsx").then(
        ({ ResultRevealDemo }) => ({
          default: () => <ResultRevealDemo number={0} />,
        }),
      ),
    ),
    待機画面: rouletteScreen("WaitingRoomLab"),
    観戦パネル: rouletteScreen("SpectatorLab"),
    試合の操作: rouletteScreen("MatchControlsLab"),
    精算表: lazy(() => import("./demos/roulette/roulette-payout-summary.tsx")),
    BLUFFの収支の内訳: lazy(() => import("./demos/roulette/bluff-breakdown.tsx")),
    当たり目: lazy(() => import("./demos/roulette/bet-outcome.tsx")),
    当選番号の光: lazy(() => import("./demos/roulette/liar-glow.tsx")),
    チップ上限の表示: lazy(() => import("./demos/roulette/chip-limit-notice.tsx")),
    接続の引き継ぎ表示: lazy(() => import("./demos/roulette/connection-replaced.tsx")),
    // scaffold:asset-view:roulette
  },
  "splender-roulette": {
    専用室: lazy(() => import("../../games/splender-roulette/splender-room-demo.tsx")),
    専用卓: lazy(() => import("../../games/splender-roulette/table-demo.tsx")),
    貴族タイル: lazy(() => import("../../games/splender-roulette/noble-demo.tsx")),
    カード: lazy(() => import("../../games/splender-roulette/card-demo.tsx")),
    宝石チップ: lazy(() => import("../../games/splender-roulette/gem-demo.tsx")),
    フェーズ切り替えの案内: lazy(() => import("./demos/splender-roulette/phase-announce.tsx")),
    予約カードの欄: lazy(() => import("./demos/splender-roulette/reserved-hand.tsx")),
    割引強化: lazy(() => import("./demos/splender-roulette/discount-upgrade.tsx")),
    精算表: lazy(() => import("./demos/splender-roulette/splender-payout-summary.tsx")),
    行動の効果音: lazy(() => import("./demos/splender-roulette/action-sounds.tsx")),
    ルール設定: lazy(() => import("./demos/splender-roulette/settings-dialog.tsx")),
    シルクロードの商店街: lazy(() => import("./demos/splender-roulette/silk-road-market.tsx")),
    // scaffold:asset-view:splender-roulette
  },
  "grand-seven": {
    画面: lazy(() => import("./demos/grand-seven/screen.tsx")),
    卓と視点: lazy(() => import("./demos/grand-seven/dealer-table.tsx")),
    札: lazy(() => import("./demos/grand-seven/number-cards.tsx")),
    札の演出: lazy(() => import("./demos/grand-seven/card-effects.tsx")),
    チップの演出: lazy(() => import("./demos/grand-seven/chip-effects.tsx")),
    効果音: lazy(() => import("./demos/grand-seven/effect-sounds.tsx")),
    月夜の水盤の庭: lazy(() => import("./demos/grand-seven/moon-garden.tsx")),
    // scaffold:asset-view:grand-seven
  },
  // ゲームに属さない共通のデモと、まだゲームごとの形に移していないデモ。
  other: {
    カジノフロア: lazy(() => import("./demos/roulette/casino-map.tsx")),
    入口と受付: lazy(() => import("./demos/roulette/casino-entrance.tsx")),
    カジノ背景: integratedTable(true),
    "ルール設定（ホスト）": lazy(() =>
      import("../../games/roulette/presentation/game-settings-demo.tsx").then(
        ({ default: SettingsDemo }) => ({
          default: () => <SettingsDemo participant={false} />,
        }),
      ),
    ),
    "ルール確認（参加者）": lazy(() =>
      import("../../games/roulette/presentation/game-settings-demo.tsx").then(
        ({ default: SettingsDemo }) => ({
          default: () => <SettingsDemo participant />,
        }),
      ),
    ),
    デスマッチの試合結果: lazy(
      () => import("../../games/roulette/presentation/deathmatch/match-result-demo.tsx"),
    ),
    "JEWEL RACEの宝石演出": lazy(
      () => import("../../games/roulette/presentation/jewel-race/jewel-demo.tsx"),
    ),
    "TARGET RACEの目標資産額": lazy(
      () => import("../../games/roulette/presentation/target-race/target-race-demo.tsx"),
    ),
    "BLUFFの役職・投票演出": lazy(
      () => import("../../games/roulette/presentation/bluff/bluff-demo.tsx"),
    ),
    "SIMPLEの順位・試合結果": lazy(
      () => import("../../games/roulette/presentation/standings/ranked-demo.tsx"),
    ),
    デスマッチの脱落演出: lazy(
      () => import("../../games/roulette/presentation/deathmatch/elimination-demo.tsx"),
    ),
    "3D画面のエラー案内": lazy(() => import("./demos/roulette/webgl-error.tsx")),
  },
};

export const LAB_GROUPS: readonly LabGroup[] = LAB_CATALOG.map(({ id, label, buttons }) => {
  const views: Readonly<Record<string, LabView>> = VIEWS[id];
  return {
    id,
    label,
    demos: buttons.map((button) => ({
      label: button.label,
      View: views[button.label],
    })),
  };
});
export const labGroup = (id: string | null) => LAB_GROUPS.find((group) => group.id === id);
