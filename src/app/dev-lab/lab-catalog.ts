import type { CasinoGameId } from "../../../shared/casino-games.ts";
import { SPLENDER_VIEWS } from "../../games/splender-roulette/table-camera.ts";

/**
 * devlab のグループとボタンの一覧。表示の部品は `lab-demos.tsx` で結びつける。
 * `controls` は、ボタンを選んだ後に使える操作のうち、登録表が参照するもの。
 * テスト(Node)からも読むので、`.tsx` は読み込まない。
 */
/** devlab に画面があるゲームと、ゲームに属さない「その他」。 */
export type LabGroupId =
  | Extract<CasinoGameId, "roulette" | "splender-roulette" | "grand-seven">
  | "other";

type CatalogGroup = {
  readonly id: LabGroupId;
  readonly label: string;
  readonly buttons: readonly {
    readonly label: string;
    readonly controls: readonly string[];
  }[];
};

const button = <const Label extends string>(label: Label, controls: readonly string[] = []) => ({
  label,
  controls,
});

/** 「専用卓」で作れる状態の名前。作り方は `splender-scenarios.ts`。 */
export const SPLENDER_SCENARIO_NAMES = [
  "貴族の選択中",
  "貴族の獲得",
  "他人の手番",
  "救済の直前",
  "予約済み",
  "6人",
  "切断中",
  "無効試合",
  "試合終了",
] as const;

export type SplenderScenarioName = (typeof SPLENDER_SCENARIO_NAMES)[number];

/** 「専用卓」「専用室」で直接選べるカメラ視点。定義は本番の `table-camera.ts` が持つ。 */
export const SPLENDER_LAB_VIEWS = [
  ["board", SPLENDER_VIEWS.board],
  ["wheel", SPLENDER_VIEWS.wheel],
  ["result", "結果"],
  ["table", SPLENDER_VIEWS.table],
  ["gems", SPLENDER_VIEWS.gems],
  ["market", SPLENDER_VIEWS.market],
  ["nobles", SPLENDER_VIEWS.nobles],
  ["splender", SPLENDER_VIEWS.splender],
] as const;

const SPLENDER_TABLE_CONTROLS = [
  "待機画面",
  ...SPLENDER_LAB_VIEWS.map(([, label]) => `視点: ${label}`),
];

export const LAB_CATALOG = [
  {
    id: "roulette",
    label: "ROULETTE",
    buttons: [
      button("統合テーブル", ["両替", "NPCのBET"]),
      button("ホイール"),
      button("BETボード"),
      button("コイン"),
      button("テーブル"),
      button("コイン描画計測"),
      button("当選数字演出"),
      button("待機画面"),
      button("観戦パネル"),
      button("試合の操作"),
      button("精算表"),
      button("BLUFFの収支の内訳"),
      button("当たり目"),
      button("当選番号の光"),
      button("チップ上限の表示"),
      button("接続の引き継ぎ表示"),
      // scaffold:asset-catalog:roulette
    ],
  },
  {
    id: "splender-roulette",
    label: "SPLENDER ROULETTE",
    buttons: [
      button("専用室", SPLENDER_TABLE_CONTROLS),
      button("専用卓", [...SPLENDER_SCENARIO_NAMES, ...SPLENDER_TABLE_CONTROLS]),
      button("貴族タイル"),
      button("カード"),
      button("宝石チップ"),
      button("フェーズ切り替えの案内"),
      button("予約カードの欄"),
      button("割引強化"),
      button("精算表"),
      button("行動の効果音"),
      button("ルール設定"),
      button("シルクロードの商店街"),
      // scaffold:asset-catalog:splender-roulette
    ],
  },
  {
    id: "grand-seven",
    label: "GRAND SEVEN",
    buttons: [
      button("画面"),
      button("卓と視点"),
      button("札"),
      button("札の演出"),
      button("チップの演出"),
      button("効果音"),
      button("月夜の水盤の庭"),
      // scaffold:asset-catalog:grand-seven
    ],
  },
  {
    id: "other",
    label: "その他",
    buttons: [
      button("カジノフロア"),
      button("入口と受付"),
      button("カジノ背景"),
      button("ルール設定（ホスト）"),
      button("ルール確認（参加者）"),
      button("デスマッチの試合結果"),
      button("JEWEL RACEの宝石演出"),
      button("TARGET RACEの目標資産額"),
      button("BLUFFの役職・投票演出"),
      button("SIMPLEの順位・試合結果"),
      button("デスマッチの脱落演出"),
      button("3D画面のエラー案内"),
    ],
  },
] as const satisfies readonly CatalogGroup[];

/** グループごとのボタン名。表示の部品の結びつけ忘れを、型チェックで見つける。 */
export type LabButtonLabel<Id extends LabGroupId> = Extract<
  (typeof LAB_CATALOG)[number],
  { id: Id }
>["buttons"][number]["label"];
