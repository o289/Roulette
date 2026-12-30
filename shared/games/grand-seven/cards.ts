/** 札の絵のファイル名。`scripts/grand-seven-model/cards.py` の `FACES` の名前と同じ(裏の絵の `back` を除く)。 */
export const GRAND_SEVEN_FACES = [
  "n00",
  "n01",
  "n02",
  "n03",
  "n04",
  "n05",
  "n06",
  "n07",
  "n08",
  "n09",
  "n10",
  "n11",
  "n12",
  "n13",
  "plus02",
  "plus04",
  "plus06",
  "plus08",
  "plus10",
  "times2",
  "second",
  "freeze",
  "three",
] as const;
export type GrandSevenFace = (typeof GRAND_SEVEN_FACES)[number];

/** id はラウンド内で一意で、置き場が変わっても同じ。引いた順に付け、中身を表さない。 */
export type GrandSevenCard = { id: string; face: GrandSevenFace };
export type GrandSevenHiddenCard = { id: string; face: null };

/** 数字の札の値(n07 → 7)。数字の札でなければ null。 */
export function numberValue(face: GrandSevenFace): number | null {
  return face.startsWith("n") ? Number(face.slice(1)) : null;
}

/** 加算の札の値(plus04 → 4)。加算の札でなければ null。 */
export function bonusValue(face: GrandSevenFace): number | null {
  return face.startsWith("plus") ? Number(face.slice(4)) : null;
}
