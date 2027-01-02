import type { CasinoGameId } from "../../../shared/casino-games.ts";
import type { LabGroupId } from "./lab-catalog.ts";

/** devlab で確認すべきアセット1件。`source` は本番側のファイル、`demo` は確認できる入口。 */
export type AssetEntry = {
  readonly id: string;
  readonly game: CasinoGameId;
  readonly kind: "3d" | "effect" | "ui" | "state";
  readonly label: string;
  readonly source: readonly string[];
  readonly demo: {
    readonly group: LabGroupId;
    readonly button: string;
    /** ボタンを選んだ後に使う操作や、状態のシナリオの名前。 */
    readonly control?: string;
  };
};

type Kind = AssetEntry["kind"];

const entry =
  (game: Exclude<LabGroupId, "other">) =>
  (
    id: string,
    kind: Kind,
    label: string,
    source: readonly string[],
    button: string,
    { group = game, control }: { group?: LabGroupId; control?: string } = {},
  ): AssetEntry => ({
    id,
    game,
    kind,
    label,
    source,
    demo: { group, button, control },
  });

const roulette = entry("roulette");
const splender = entry("splender-roulette");

const INTEGRATED = [
  "src/games/roulette/scene/integrated-scene.ts",
  "src/games/roulette/roulette-game.tsx",
];
const PLAY_TABLE = "src/games/splender-roulette/splender-play-table.tsx";
const TABLE_SCENE = "src/games/splender-roulette/table-scene.ts";

const view = (id: string, label: string) =>
  splender(
    id,
    "3d",
    `カメラ視点: ${label}`,
    ["src/games/splender-roulette/table-camera.ts"],
    "専用卓",
    {
      control: `視点: ${label}`,
    },
  );
const state = (id: string, scenario: string) =>
  splender(
    id,
    "state",
    scenario,
    [PLAY_TABLE, "server/core/games/splender-roulette/state.ts"],
    "専用卓",
    {
      control: scenario,
    },
  );

export const ASSET_REGISTRY: readonly AssetEntry[] = [
  // ROULETTE: 3D
  roulette(
    "roulette-wheel",
    "3d",
    "ホイール",
    ["src/games/common/wheel/wheel-component.ts", "src/games/roulette/scene/roulette-scene.ts"],
    "ホイール",
  ),
  roulette(
    "roulette-board",
    "3d",
    "BETボード",
    ["src/games/common/board/board-component.ts", "src/games/roulette/board/board-scene.ts"],
    "BETボード",
  ),
  roulette("roulette-chips", "3d", "コイン", ["src/games/common/scene/chip-scene.ts"], "コイン"),
  roulette(
    "roulette-table",
    "3d",
    "テーブル",
    ["src/games/roulette/scene/table-scene.ts", "src/games/common/scene/table-model.ts"],
    "テーブル",
  ),
  roulette(
    "roulette-dealer-tray",
    "3d",
    "ディーラートレイ",
    ["src/games/common/scene/table-assets.ts"],
    "統合テーブル",
  ),
  roulette(
    "roulette-background",
    "3d",
    "背景",
    ["src/games/roulette/scene/room-scene.ts"],
    "カジノ背景",
    {
      group: "other",
    },
  ),
  roulette(
    "casino-map",
    "ui",
    "カジノフロア",
    [
      "src/features/lobby/casino-map.tsx",
      "src/features/lobby/casino-map-backdrop.tsx",
      "src/features/lobby/casino-table-art.tsx",
      "src/features/lobby/casino-game-card.tsx",
      "src/features/lobby/use-map-pan.ts",
    ],
    "カジノフロア",
    { group: "other" },
  ),
  roulette(
    "casino-entrance",
    "ui",
    "入口と受付",
    [
      "src/features/lobby/entry-view.tsx",
      "src/features/lobby/entrance-art.tsx",
      "src/features/lobby/reception-art.tsx",
    ],
    "入口と受付",
    { group: "other" },
  ),
  // ROULETTE: 演出
  roulette(
    "roulette-result-reveal",
    "effect",
    "当選数字",
    ["src/games/common/presentation/result-reveal.tsx"],
    "当選数字演出",
  ),
  roulette(
    "roulette-no-more-bets",
    "effect",
    "受付終了",
    ["src/games/common/presentation/no-more-bets.tsx"],
    "統合テーブル",
  ),
  roulette(
    "roulette-settlement",
    "effect",
    "配当",
    [
      "src/games/common/scene/chip-settlement-scene.ts",
      "src/games/common/scene/dolly-scene.ts",
      ...INTEGRATED,
    ],
    "統合テーブル",
  ),
  roulette(
    "roulette-match-results",
    "effect",
    "試合結果",
    ["src/games/roulette/presentation/deathmatch/match-results.tsx"],
    "デスマッチの試合結果",
    { group: "other" },
  ),
  roulette(
    "roulette-elimination",
    "effect",
    "脱落",
    ["src/games/roulette/presentation/deathmatch/elimination.tsx"],
    "デスマッチの脱落演出",
    { group: "other" },
  ),
  roulette(
    "roulette-jewel-race",
    "effect",
    "JEWEL RACE",
    ["src/games/roulette/presentation/jewel-race/jewel-presentation.tsx"],
    "JEWEL RACEの宝石演出",
    { group: "other" },
  ),
  roulette(
    "roulette-target-race",
    "effect",
    "TARGET RACE",
    ["src/games/roulette/presentation/target-race/target-race-presentation.tsx"],
    "TARGET RACEの目標資産額",
    { group: "other" },
  ),
  roulette(
    "roulette-bluff",
    "effect",
    "BLUFF",
    ["src/games/roulette/presentation/bluff/bluff-presentation.tsx"],
    "BLUFFの役職・投票演出",
    { group: "other" },
  ),
  roulette(
    "roulette-ranked",
    "effect",
    "SIMPLE(順位表と試合結果)",
    ["src/games/roulette/presentation/standings/ranked-presentation.tsx"],
    "SIMPLEの順位・試合結果",
    { group: "other" },
  ),
  // ROULETTE: 操作UI
  roulette(
    "roulette-chip-controls",
    "ui",
    "チップ操作",
    [
      "src/games/common/presentation/bet-amount-controls.tsx",
      "src/games/common/scene/selected-chip-scene.ts",
    ],
    "統合テーブル",
  ),
  roulette(
    "roulette-exchange-dialog",
    "ui",
    "両替",
    ["src/games/common/presentation/chip-exchange-dialog.tsx"],
    "統合テーブル",
    { control: "両替" },
  ),
  roulette(
    "roulette-bet-guide",
    "ui",
    "BETガイド",
    ["src/games/common/presentation/bet-guide.tsx"],
    "統合テーブル",
  ),
  roulette(
    "roulette-game-settings",
    "ui",
    "ルール設定",
    ["src/games/roulette/presentation/game-settings.tsx"],
    "ルール設定（ホスト）",
    { group: "other" },
  ),
  roulette(
    "roulette-waiting-room",
    "ui",
    "待機画面",
    ["src/games/roulette/roulette-room.tsx"],
    "待機画面",
  ),
  roulette(
    "roulette-spectator-panel",
    "ui",
    "観戦パネル",
    ["src/games/roulette/presentation/deathmatch/elimination.tsx"],
    "観戦パネル",
  ),
  roulette(
    "roulette-match-controls",
    "ui",
    "試合の操作",
    ["src/games/roulette/presentation/deathmatch/match-controls.tsx"],
    "試合の操作",
  ),
  roulette(
    "roulette-npc-bet-motion",
    "effect",
    "NPCのBET動作",
    ["src/games/roulette/scene/npc-bet-motion.ts"],
    "統合テーブル",
    { control: "NPCのBET" },
  ),
  // SPLENDER ROULETTE: 3D
  splender("splender-table", "3d", "卓", [TABLE_SCENE], "専用卓"),
  splender(
    "splender-cards",
    "3d",
    "カード",
    [
      "src/games/splender-roulette/card-visual.ts",
      "src/games/splender-roulette/card-demo-scene.ts",
    ],
    "カード",
  ),
  splender(
    "splender-nobles",
    "3d",
    "貴族タイル",
    [
      "src/games/splender-roulette/noble-visual.ts",
      "src/games/splender-roulette/noble-demo-scene.ts",
    ],
    "貴族タイル",
  ),
  splender(
    "splender-gem-chips",
    "3d",
    "宝石チップ",
    ["src/games/splender-roulette/gem-chip.ts", "src/games/splender-roulette/gem-demo-scene.ts"],
    "宝石チップ",
  ),
  splender(
    "splender-market",
    "3d",
    "市場",
    ["src/games/splender-roulette/table-market.ts"],
    "専用卓",
  ),
  view("splender-view-board", "ベット盤"),
  view("splender-view-wheel", "ルーレット"),
  view("splender-view-result", "結果"),
  view("splender-view-table", "卓全体"),
  view("splender-view-gems", "宝石"),
  view("splender-view-market", "カード市場"),
  view("splender-view-nobles", "貴族"),
  // SPLENDER ROULETTE: 演出
  splender(
    "splender-result-reveal",
    "effect",
    "出目発表",
    ["src/games/common/presentation/result-reveal.tsx"],
    "専用卓",
  ),
  splender(
    "splender-no-more-bets",
    "effect",
    "BET締切",
    ["src/games/common/presentation/no-more-bets.tsx"],
    "専用卓",
  ),
  splender(
    "splender-settlement",
    "effect",
    "配当",
    ["src/games/splender-roulette/splender-settlement.ts", TABLE_SCENE],
    "専用卓",
  ),
  splender(
    "splender-match-result",
    "effect",
    "試合結果",
    ["src/games/splender-roulette/splender-match-result.tsx"],
    "専用卓",
  ),
  // SPLENDER ROULETTE: 操作UI
  splender(
    "splender-status-hud",
    "ui",
    "状態表示",
    [
      "src/games/splender-roulette/splender-status-hud.tsx",
      "src/games/splender-roulette/splender-player-column.tsx",
    ],
    "専用卓",
  ),
  splender(
    "splender-chip-controls",
    "ui",
    "札とチップ操作",
    [
      "src/games/splender-roulette/splender-action-panel.tsx",
      "src/games/common/presentation/bet-amount-controls.tsx",
    ],
    "専用卓",
  ),
  splender(
    "splender-bet-guide",
    "ui",
    "BETガイド",
    ["src/games/splender-roulette/splender-bet-guide-note.tsx"],
    "専用卓",
  ),
  splender(
    "splender-exchange-dialog",
    "ui",
    "両替",
    ["src/games/common/presentation/chip-exchange-dialog.tsx"],
    "専用卓",
  ),
  splender(
    "splender-gem-panel",
    "ui",
    "宝石のパネル",
    ["src/games/splender-roulette/splender-gem-panel.tsx"],
    "専用卓",
  ),
  splender(
    "splender-card-panel",
    "ui",
    "カードと山札のパネル",
    ["src/games/splender-roulette/splender-card-panel.tsx"],
    "専用卓",
  ),
  splender(
    "splender-noble-panel",
    "ui",
    "貴族の選択パネル",
    ["src/games/splender-roulette/splender-noble-panel.tsx"],
    "専用卓",
    { control: "貴族の選択中" },
  ),
  splender(
    "splender-waiting-panel",
    "ui",
    "待機画面",
    ["src/games/splender-roulette/splender-waiting-panel.tsx"],
    "専用卓",
    { control: "待機画面" },
  ),
  // SPLENDER ROULETTE: 状態
  state("splender-state-noble-acquired", "貴族の獲得"),
  state("splender-state-other-turn", "他人の手番"),
  state("splender-state-rescue", "救済の直前"),
  state("splender-state-reserved", "予約済み"),
  state("splender-state-six-players", "6人"),
  state("splender-state-disconnected", "切断中"),
  state("splender-state-invalid", "無効試合"),
  state("splender-state-finished", "試合終了"),
  splender(
    "phase-announce",
    "effect",
    "フェーズ切り替えの案内",
    [
      "src/games/splender-roulette/splender-phase-announce.tsx",
      "src/games/splender-roulette/phase-announce.ts",
    ],
    "フェーズ切り替えの案内",
  ),
  splender(
    "reserved-hand",
    "ui",
    "予約カードの欄",
    [
      "src/games/splender-roulette/splender-reserved-hand.tsx",
      "src/games/splender-roulette/splender-reserved-purchase-panel.tsx",
    ],
    "予約カードの欄",
  ),
  splender(
    "discount-upgrade",
    "ui",
    "割引強化",
    ["src/games/splender-roulette/splender-discount-upgrade-panel.tsx"],
    "割引強化",
  ),
  roulette(
    "roulette-payout-summary",
    "effect",
    "精算表",
    [
      "src/games/common/presentation/payout-summary/payout-summary-presentation.tsx",
      "src/games/common/presentation/payout-summary/payout-summary-model.ts",
      "src/games/common/presentation/payout-summary/payout-summary-flow.ts",
      "src/games/common/presentation/payout-summary/use-payout-summary.ts",
    ],
    "精算表",
  ),
  splender(
    "splender-payout-summary",
    "effect",
    "精算表",
    [
      "src/games/common/presentation/payout-summary/payout-summary-presentation.tsx",
      "src/games/common/presentation/payout-summary/payout-summary-model.ts",
      "src/games/common/presentation/payout-summary/payout-summary-flow.ts",
      "src/games/common/presentation/payout-summary/use-payout-summary.ts",
    ],
    "精算表",
  ),
  splender(
    "action-sounds",
    "effect",
    "行動の効果音",
    [
      "src/games/splender-roulette/action-sound.ts",
      "src/games/splender-roulette/action-sound-audio.ts",
      PLAY_TABLE,
    ],
    "行動の効果音",
  ),
  roulette(
    "bluff-breakdown",
    "ui",
    "BLUFFの収支の内訳",
    ["src/games/roulette/presentation/bluff/bluff-breakdown-panel.tsx"],
    "BLUFFの収支の内訳",
  ),
  roulette(
    "bet-outcome",
    "ui",
    "当たり目",
    ["src/games/common/presentation/bet-outcome/bet-outcome-panel.tsx"],
    "当たり目",
  ),
  roulette(
    "liar-glow",
    "effect",
    "当選番号の光",
    ["src/games/roulette/board/liar-glow.ts"],
    "当選番号の光",
  ),
  roulette(
    "chip-limit-notice",
    "ui",
    "チップ上限の表示",
    ["src/games/roulette/presentation/chip-limit-notice/chip-limit-notice.tsx"],
    "チップ上限の表示",
  ),
  roulette(
    "connection-replaced",
    "ui",
    "connection-replaced",
    ["src/game/presentation/connection-replaced/connection-replaced.tsx"],
    "接続の引き継ぎ表示",
  ),
  roulette(
    "webgl-error",
    "ui",
    "3D画面のエラー案内",
    ["src/game/presentation/webgl-error/webgl-error.tsx"],
    "3D画面のエラー案内",
    { group: "other" },
  ),
  splender(
    "settings-dialog",
    "ui",
    "ルール設定",
    ["src/games/splender-roulette/splender-settings-dialog.tsx"],
    "ルール設定",
  ),
  entry("grand-seven")(
    "grand-seven-screen",
    "ui",
    "GRAND SEVEN の画面",
    [
      "src/games/grand-seven/play-screen.tsx",
      "src/games/grand-seven/action-panel.tsx",
      "src/games/grand-seven/card-panel.tsx",
      "src/games/grand-seven/waiting-panel.tsx",
    ],
    "画面",
  ),
  entry("grand-seven")(
    "dealer-table",
    "3d",
    "卓と視点",
    ["src/games/grand-seven/scene/table-scene.ts", "src/games/grand-seven/scene/table-camera.ts"],
    "卓と視点",
  ),
  entry("grand-seven")(
    "number-cards",
    "3d",
    "数字の札と特殊の札",
    ["src/games/grand-seven/scene/card-visual.ts", "src/games/common/scene/card-visual.ts"],
    "札",
  ),
  entry("grand-seven")(
    "card-effects",
    "effect",
    "札の演出",
    [
      "src/games/grand-seven/presentation/effect-overlay.tsx",
      "src/games/grand-seven/presentation/effect-plan.ts",
      "src/games/grand-seven/presentation/grand-seven-stage.tsx",
      "src/games/grand-seven/presentation/use-cue-playback.ts",
    ],
    "札の演出",
  ),
  entry("grand-seven")(
    "chip-effects",
    "effect",
    "チップの演出",
    [
      "src/games/grand-seven/scene/chip-layout.ts",
      "src/games/grand-seven/presentation/effect-plan.ts",
    ],
    "チップの演出",
  ),
  entry("grand-seven")(
    "effect-sounds",
    "effect",
    "効果音",
    [
      "src/games/grand-seven/sound/effect-sounds.ts",
      "src/games/grand-seven/sound/sound-cues.ts",
      "src/games/grand-seven/sound/use-effect-sounds.ts",
    ],
    "効果音",
  ),
  entry("grand-seven")(
    "moon-garden",
    "3d",
    "月夜の水盤の庭",
    ["src/games/grand-seven/scene/room-scene.ts"],
    "月夜の水盤の庭",
  ),
  splender(
    "silk-road-market",
    "3d",
    "シルクロードの商店街",
    ["src/games/splender-roulette/splender-room.ts"],
    "シルクロードの商店街",
  ),
  // scaffold:asset-registry
];
