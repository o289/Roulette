import type { GrandSevenFace } from "../../../../shared/games/grand-seven/cards.ts";

/** ゲーム開始の人数で決まる山札の内訳(要件5〜7)。 */
export function deckComposition(playerCount: number) {
  const counts: Partial<Record<GrandSevenFace, number>> = {};
  const highest = playerCount >= 4 ? 13 : 12;
  for (let value = 0; value <= highest; value++)
    counts[`n${String(value).padStart(2, "0")}` as GrandSevenFace] = Math.max(1, value);
  for (const face of ["plus02", "plus04", "plus06", "plus08", "plus10", "times2"] as const)
    counts[face] = 1;
  counts.second = playerCount;
  counts.freeze = Math.ceil(playerCount / 2);
  counts.three = 3;
  return counts;
}

/** 混ぜた山札を作る。先頭が、次に引く札。 */
export function createPlayerDeck(playerCount: number, random: () => number): GrandSevenFace[] {
  const deck = Object.entries(deckComposition(playerCount)).flatMap(([face, count]) =>
    Array<GrandSevenFace>(count).fill(face as GrandSevenFace),
  );
  for (let index = deck.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [deck[index], deck[other]] = [deck[other]!, deck[index]!];
  }
  return deck;
}
