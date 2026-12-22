import type { CasinoGameId } from "../../../shared/casino-games.ts";

/**
 * devlab のグループとボタンの一覧。表示の部品は `lab-demos.tsx` で結びつける。
 * `controls` は、ボタンを選んだ後に使える操作のうち、登録表が参照するもの。
 * テスト(Node)からも読むので、`.tsx` は読み込まない。
 */
/** devlab に画面があるゲームと、ゲームに属さない「その他」。 */
export type LabGroupId = Extract<CasinoGameId, "roulette" | "splender-roulette"> | "other";

type CatalogGroup = {
  readonly id: LabGroupId;
  readonly label: string;
  readonly buttons: readonly { readonly label: string; readonly controls: readonly string[] }[];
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

export const LAB_CATALOG = [
  {
    id: "roulette",
    label: "ROULETTE",
    buttons: [
      button("統合テーブル"),
      button("ホイール"),
      button("BETボード"),
      button("コイン"),
      button("テーブル"),
      button("コイン描画計測"),
      button("当選数字演出"),
    ],
  },
  {
    id: "splender-roulette",
    label: "SPLENDER ROULETTE",
    buttons: [
      button("専用室"),
      button("専用卓", SPLENDER_SCENARIO_NAMES),
      button("貴族タイル"),
      button("カード"),
      button("宝石チップ"),
    ],
  },
  {
    id: "other",
    label: "その他",
    buttons: [
      button("カジノフロア"),
      button("カジノ背景"),
      button("ルール設定（ホスト）"),
      button("ルール確認（参加者）"),
      button("デスマッチの試合結果"),
      button("JEWEL RACEの宝石演出"),
      button("TARGET RACEの目標資産額"),
      button("BLUFFの役職・投票演出"),
      button("SIMPLEの順位・試合結果"),
      button("デスマッチの脱落演出"),
    ],
  },
] as const satisfies readonly CatalogGroup[];

/** グループごとのボタン名。表示の部品の結びつけ忘れを、型チェックで見つける。 */
export type LabButtonLabel<Id extends LabGroupId> = Extract<
  (typeof LAB_CATALOG)[number],
  { id: Id }
>["buttons"][number]["label"];
