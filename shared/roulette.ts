export const EUROPEAN_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;
// ラウンドとホイールフレームの通信値を数値に保つため、専用の数値ポケットIDを使う。
export const DOUBLE_ZERO = 37;
export const AMERICAN_ORDER = [
  0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, 37, 27, 10, 25, 29, 12, 8,
  19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2,
] as const;
export const JEWEL_POCKETS = [
  { id: 38, name: "Ruby", color: "#a71930", after: 12, wheelIndex: 4 },
  { id: 39, name: "Sapphire", color: "#2474b8", after: 15, wheelIndex: 11 },
  { id: 40, name: "Emerald", color: "#23845c", after: 18, wheelIndex: 18 },
  { id: 41, name: "Amethyst", color: "#8753a5", after: 21, wheelIndex: 26 },
  { id: 42, name: "Topaz", color: "#d68d28", after: 24, wheelIndex: 33 },
  { id: 43, name: "Onyx", color: "#262522", after: 27, wheelIndex: 40 },
] as const;
export type JewelPocket = (typeof JEWEL_POCKETS)[number];
export const JEWELRY_ORDER = [
  0, 28, 9, 26, 38, 30, 11, 7, 20, 32, 17, 39, 5, 22, 34, 15, 3, 24, 40, 36, 13, 1, 37, 27, 10, 25,
  41, 29, 12, 8, 19, 31, 18, 42, 6, 21, 33, 16, 4, 23, 43, 35, 14, 2,
] as const;
export type RouletteVariant = "european" | "american" | "jewelry";
export const DEFAULT_ROULETTE_VARIANT: RouletteVariant = "european";
export const JEWELRY_WHEEL_SCALE = 1.16;

export function jewelPocket(number: number): JewelPocket | undefined {
  return JEWEL_POCKETS.find((pocket) => pocket.id === number);
}

export function isJewelPocket(number: number): boolean {
  return jewelPocket(number) !== undefined;
}

export function pocketOrder(variant: RouletteVariant): readonly number[] {
  return variant === "jewelry"
    ? JEWELRY_ORDER
    : variant === "american"
      ? AMERICAN_ORDER
      : EUROPEAN_ORDER;
}

export function pocketLabel(number: number): string {
  const jewel = jewelPocket(number);
  if (jewel) return jewel.name;
  return number === DOUBLE_ZERO ? "00" : String(number);
}

export const EUROPEAN_RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);
export function pocketColor(
  number: number,
): "green" | "red" | "black" | "ruby" | "sapphire" | "emerald" | "amethyst" | "topaz" | "onyx" {
  const jewel = jewelPocket(number);
  if (jewel) return jewel.name.toLowerCase() as ReturnType<typeof pocketColor>;
  return number === 0 || number === DOUBLE_ZERO
    ? "green"
    : EUROPEAN_RED_NUMBERS.has(number)
      ? "red"
      : "black";
}
