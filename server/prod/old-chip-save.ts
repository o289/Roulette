/** 保有枚数に額面1の欄があれば、額面が4種類だった頃の保存。 */
export const hasOldChipCounts = (counts: object) => "1" in counts;
