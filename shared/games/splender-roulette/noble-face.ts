import type { CardGemKind } from "./card-face.ts";

export const NOBLE_PORTRAITS = [
  "king",
  "queen",
  "duchess",
  "count",
  "princess",
  "knight",
  "merchant",
  "prince",
] as const;
export type NoblePortrait = (typeof NOBLE_PORTRAITS)[number];
export const NOBLE_PORTRAIT_LABELS: Record<NoblePortrait, string> = {
  king: "国王",
  queen: "女王",
  duchess: "公爵夫人",
  count: "伯爵",
  princess: "王女",
  knight: "騎士",
  merchant: "女商人",
  prince: "王子",
};

export type NobleRequirement = Readonly<{ kind: CardGemKind; cards: number }>;
export type NobleFace = Readonly<{
  id: string;
  portrait: NoblePortrait;
  points: number;
  requirements: readonly NobleRequirement[];
}>;
