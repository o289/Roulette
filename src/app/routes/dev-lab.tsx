import { lazy, Suspense, useState } from "react";
import { IntegratedTableDemo } from "../../game/GameView.tsx";

const previews = [
  {
    label: "カジノフロア",
    View: lazy(() =>
      import("../../features/lobby/casino-floor-view.tsx").then(({ CasinoFloorDemo }) => ({
        default: CasinoFloorDemo,
      })),
    ),
  },
  {
    label: "ホイール",
    View: lazy(() =>
      import("../../game/presentation/roulette-app.tsx").then(({ RouletteApp }) => ({
        default: () => <RouletteApp profile />,
      })),
    ),
  },
  {
    label: "SPLENDER ROULETTEの専用室",
    View: lazy(() => import("../../game/splender-roulette/splender-room-demo.tsx")),
  },
  {
    label: "SPLENDER ROULETTEの専用卓",
    View: lazy(() => import("../../game/splender-roulette/table-demo.tsx")),
  },
  {
    label: "SPLENDER ROULETTEの貴族タイル",
    View: lazy(() => import("../../game/splender-roulette/noble-demo.tsx")),
  },
  {
    label: "SPLENDER ROULETTEのカード",
    View: lazy(() => import("../../game/splender-roulette/card-demo.tsx")),
  },
  {
    label: "SPLENDER ROULETTEの宝石チップ",
    View: lazy(() => import("../../game/splender-roulette/gem-demo.tsx")),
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
];

export default function DevLab() {
  const [preview, setPreview] = useState<(typeof previews)[number]>();
  const [backgroundDebug, setBackgroundDebug] = useState(false);

  if (preview)
    return (
      <>
        <button type="button" className="dev-lab-return" onClick={() => setPreview(undefined)}>
          開発パネルへ戻る
        </button>
        <Suspense fallback={<p role="status">読み込み中</p>}>
          <preview.View />
        </Suspense>
      </>
    );

  return (
    <IntegratedTableDemo
      backgroundDebug={backgroundDebug}
      debugPreviews={
        <div className="dev-lab-previews" role="group" aria-label="個別プレビュー">
          {previews.map((item) => (
            <button type="button" key={item.label} onClick={() => setPreview(item)}>
              {item.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={backgroundDebug}
            onClick={() => setBackgroundDebug(!backgroundDebug)}
          >
            カジノ背景
          </button>
          <button type="button" onClick={() => window.location.assign("/?demo=prod")}>
            本番プレビュー（入口）
          </button>
        </div>
      }
    />
  );
}
