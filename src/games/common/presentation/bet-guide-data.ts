import {
  BOARD_BETS,
  getBoardBet,
  type RouletteBet,
} from "../../../../shared/games/common/board/board-model.ts";
import {
  DOUBLE_ZERO,
  JEWEL_POCKETS,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";
import { ALL_JEWELS_BET_ID } from "../../../../shared/games/common/roulette-rules.ts";

type Example = { label: string; bet: RouletteBet };
export type GuideEntry = {
  id: string;
  inside: boolean;
  name: string;
  english: string;
  placement: string;
  condition: string;
  examples: readonly Example[];
};

function sample(label: string, id: string, variant?: RouletteVariant): Example {
  const bet = getBoardBet(id, variant);
  if (!bet) throw new Error(`Unknown BET guide example: ${id}`);
  return { label, bet };
}

const outside = (labels: ReadonlyArray<readonly [string, string]>): Example[] =>
  labels.map(([label, boardLabel]) => {
    const bet = BOARD_BETS.find((value) => value.type === "outside" && value.label === boardLabel);
    if (!bet) throw new Error(`Unknown BET guide zone: ${boardLabel}`);
    return { label, bet };
  });

export const BET_GUIDE: readonly GuideEntry[] = [
  {
    id: "straight",
    inside: true,
    name: "ストレート",
    english: "Straight Up",
    placement: "選んだ番号のマスの中央にコインを置きます。",
    condition: "選んだ1つの番号が出ると当選です。0にも賭けられます。",
    examples: [sample("17", "straight:17"), sample("0", "straight:0")],
  },
  {
    id: "split",
    inside: true,
    name: "スプリット",
    english: "Split",
    placement: "隣り合う2つの番号の境界線にコインを置きます。",
    condition: "どちらかの番号が出ると当選です。0と1・2・3のいずれか1つの組み合わせも選べます。",
    examples: [
      sample("5・8の境界", "split:5-8"),
      sample("5・6の境界", "split:5-6"),
      sample("0・2の境界", "zeroSplit:0-2"),
    ],
  },
  {
    id: "street",
    inside: true,
    name: "ストリート",
    english: "Street",
    placement: "番号が3つ並ぶ1列の手前の外枠、その中央にコインを置きます。",
    condition: "選んだ列の3つの番号のいずれかが出ると当選です。",
    examples: [sample("4・5・6", "street:4-5-6")],
  },
  {
    id: "trio",
    inside: true,
    name: "トリオ",
    english: "Trio",
    placement: "0の枠と、隣り合う2つの番号の境界線が交わる点にコインを置きます。",
    condition: "0・1・2、または0・2・3のうち、選んだ組のいずれかが出ると当選です。",
    examples: [sample("0・1・2", "zeroTrio:0-1-2"), sample("0・2・3", "zeroTrio:0-2-3")],
  },
  {
    id: "corner",
    inside: true,
    name: "コーナー",
    english: "Corner",
    placement: "4つの番号のマスが交わる角にコインを置きます。",
    condition: "コインに接する4つの番号のいずれかが出ると当選です。",
    examples: [sample("5・6・8・9", "corner:5-6-8-9")],
  },
  {
    id: "first-four",
    inside: true,
    name: "ファーストフォー",
    english: "First Four",
    placement: "0と1の境界線と、番号欄の手前の外枠が交わる点にコインを置きます。",
    condition: "0・1・2・3のいずれかが出ると当選です。",
    examples: [sample("0・1・2・3", "zeroFour:0-1-2-3")],
  },
  {
    id: "six-line",
    inside: true,
    name: "シックスライン",
    english: "Six Line",
    placement: "隣り合う2列の境界線と、番号欄の手前の外枠が交わる点にコインを置きます。",
    condition: "2列に含まれる6つの番号のいずれかが出ると当選です。",
    examples: [sample("4〜9", "line:4-5-6-7-8-9")],
  },
  {
    id: "dozen",
    inside: false,
    name: "ダズン",
    english: "Dozen",
    placement: "「1st 12」「2nd 12」「3rd 12」のいずれかの欄にコインを置きます。",
    condition: "選んだ欄の12個の番号のいずれかが出ると当選です。",
    examples: BOARD_BETS.filter((bet) => bet.type === "dozen").map((bet) => ({
      label: `${bet.numbers[0]}〜${bet.numbers.at(-1)}`,
      bet,
    })),
  },
  {
    id: "column",
    inside: false,
    name: "カラム",
    english: "Column",
    placement: "番号欄の右にある3つの「2 to 1」のうち、選んだ横列の端にコインを置きます。",
    condition: "選んだ横列に並ぶ12個の番号のいずれかが出ると当選です。",
    examples: BOARD_BETS.filter((bet) => bet.type === "column").map((bet, index) => ({
      label: ["上段", "中段", "下段"][index],
      bet,
    })),
  },
  {
    id: "color",
    inside: false,
    name: "赤・黒",
    english: "Red / Black",
    placement: "赤または黒のひし形が描かれた欄にコインを置きます。",
    condition: "選んだ色の番号が出ると当選です。",
    examples: outside([
      ["赤", "RED"],
      ["黒", "BLACK"],
    ]),
  },
  {
    id: "parity",
    inside: false,
    name: "奇数・偶数",
    english: "Odd / Even",
    placement: "「ODD」（奇数）か「EVEN」（偶数）の欄にコインを置きます。",
    condition: "選んだ奇数または偶数が出ると当選です。",
    examples: outside([
      ["奇数", "ODD"],
      ["偶数", "EVEN"],
    ]),
  },
  {
    id: "half",
    inside: false,
    name: "ロー・ハイ",
    english: "Low / High",
    placement: "「1 to 18」か「19 to 36」の欄にコインを置きます。",
    condition: "選んだ範囲内の番号が出ると当選です。",
    examples: outside([
      ["1〜18", "1 to 18"],
      ["19〜36", "19 to 36"],
    ]),
  },
];

export const BET_GUIDE_EXAMPLE_STAKE = 100;
export function grossBetMultiplier(bet: RouletteBet) {
  return bet.multiplier + 1;
}

const [straight, split, street, trio, corner, , ...outsideAndSixLine] = BET_GUIDE;
const AMERICAN_BET_GUIDE: readonly GuideEntry[] = [
  {
    ...straight,
    condition: "選んだ番号が出ると当選です。0と00は別々の番号として扱います。",
    examples: [
      ...straight.examples.slice(0, 1),
      sample("0", "straight:0", "american"),
      sample("00", `straight:${DOUBLE_ZERO}`, "american"),
    ],
  },
  {
    ...split,
    condition: "どちらかの番号が出ると当選です。0と00の境界にも賭けられます。",
    examples: [
      ...split.examples.slice(0, 2),
      sample("0・00の境界", `zeroSplit:0-${DOUBLE_ZERO}`, "american"),
    ],
  },
  street,
  {
    ...trio,
    placement: "0・00の枠と番号欄の境界線で、3つのマスが接する点にコインを置きます。",
    condition: "選んだ組のいずれかが出ると当選です。",
    examples: [
      sample("0・1・2", "zeroTrio:0-1-2", "american"),
      sample("00・2・3", `zeroTrio:2-3-${DOUBLE_ZERO}`, "american"),
      sample("0・00・2", `zeroTrio:0-2-${DOUBLE_ZERO}`, "american"),
    ],
  },
  corner,
  {
    id: "courtesy",
    inside: true,
    name: "コーテシー・ベット",
    english: "Courtesy Bet",
    placement: "「2nd 12」と「3rd 12」の境目にある「0 / 00」枠にコインを置きます。",
    condition: "枠内のどこに置いても0と00へのスプリットになり、どちらかが出ると当選です。",
    examples: [sample("0・00", `courtesy:0-${DOUBLE_ZERO}`, "american")],
  },
  ...outsideAndSixLine,
];

const [americanStraight, ...americanRest] = AMERICAN_BET_GUIDE;
/** 宝石の配当が盤と違うゲームは、自分の倍率にした賭け先を返す。 */
type AdjustBet = (bet: RouletteBet) => RouletteBet;

// ジュエリーの盤はアメリカンの盤に宝石のマスを足したものなので、説明もアメリカン用を土台にする。
function jewelryBetGuide(adjust: AdjustBet = (bet) => bet): readonly GuideEntry[] {
  const jewels = JEWEL_POCKETS.map(({ id, name }) => sample(name, `straight:${id}`, "jewelry")).map(
    ({ label, bet }) => ({ label, bet: adjust(bet) }),
  );
  const pool = adjust(getBoardBet(ALL_JEWELS_BET_ID, "jewelry")!);
  return [
    {
      ...americanStraight,
      placement:
        "通常の番号マス、または番号欄の上にある6つの宝石マスのうち1つにコインを置きます。同じ枠への追加BETはできます。",
      condition:
        "数字は通常のストレート配当で、0と00は別々の番号として扱います。宝石ストレートは選んだ宝石だけが当選し、同じ枠への追加BETもできます。別の宝石や通常BETとは併用できません。宝石ストレートは元金込み" +
        `${grossBetMultiplier(jewels[0].bet)}倍です。`,
      examples: [...americanStraight.examples, ...jewels],
    },
    {
      id: "all-jewels",
      inside: true,
      name: "全宝石BET",
      english: "All Gems Bet",
      placement:
        "赤・黒の直下にある金色の「ALL」枠にコインを置きます。同じ枠への追加BETもできます。",
      condition: `6種類の宝石のどれかが出ると当選です。受取は元金込み${grossBetMultiplier(pool)}倍で、純利益はBET額の${pool.multiplier}倍です。通常BETや個別の宝石ストレートとは併用できません。`,
      examples: [{ label: "6種類すべて", bet: pool }],
    },
    ...americanRest,
  ];
}
const JEWELRY_BET_GUIDE = jewelryBetGuide();

export function betGuide(variant: RouletteVariant, adjust?: AdjustBet): readonly GuideEntry[] {
  return variant === "jewelry"
    ? adjust
      ? jewelryBetGuide(adjust)
      : JEWELRY_BET_GUIDE
    : variant === "american"
      ? AMERICAN_BET_GUIDE
      : BET_GUIDE;
}
