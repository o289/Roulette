import { GEM_CHIP_ORDER, type GemChipKind } from "./gem-kinds.ts";

export const CARD_LEVELS = [1, 2, 3] as const;
export type CardLevel = (typeof CARD_LEVELS)[number];
export type CardGemKind = Exclude<GemChipKind, "wild">;
export const CARD_GEM_ORDER = GEM_CHIP_ORDER.filter((kind): kind is CardGemKind => kind !== "wild");

export type CardFace = Readonly<{
  id: string;
  level: CardLevel;
  points: number;
  discount: CardGemKind;
  gemCost: Readonly<Partial<Record<CardGemKind, number>>>;
  coinCost: number;
  artwork?: string;
}>;
