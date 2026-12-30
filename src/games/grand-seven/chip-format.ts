const OKU = 100_000_000;
const CHOU = 1_000_000_000_000;

/** チップの数の表示。1億未満はそのまま、1億以上は億・兆で上4桁(切り捨て)。 */
export function formatChips(value: number): string {
  if (value < OKU) return value.toLocaleString("ja-JP");
  const [unit, size] = value < CHOU ? (["億", OKU] as const) : (["兆", CHOU] as const);
  // 小数の誤差で切り上がらないように、整数の割り算で切り捨てる。
  const scale = 10 ** Math.max(0, 4 - String(Math.floor(value / size)).length);
  return String(Math.floor(value / (size / scale)) / scale) + unit;
}
