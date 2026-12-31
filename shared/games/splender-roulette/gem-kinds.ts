/** 宝石の種類。画面の一覧は、この順番で並ぶ。 */
export const GEM_CHIP_ORDER = ["emerald", "diamond", "sapphire", "onyx", "ruby", "wild"] as const;
export type GemChipKind = (typeof GEM_CHIP_ORDER)[number];
