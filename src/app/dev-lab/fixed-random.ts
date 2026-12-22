/**
 * devlab 専用の、毎回同じ順に値を返す乱数(mulberry32)。
 * 状態のシナリオで、カードの配りと貴族の配置を同じにするために使う。
 */
export function fixedRandom(seed = 76): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
