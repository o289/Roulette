/**
 * 部屋の状態を保存する時だけ、同じ内容のチップをまとめる。
 * 並んでいる要素の違いが `id` の末尾の連番だけなら、「1つ分の内容と枚数」にして持つ。
 * 読み出す時に元へ戻すので、画面や配当の計算は変わらない。
 */
type Run = { $run: Record<string, unknown>; prefix: string; from: number; count: number };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

/** `id` を「前の部分」と「末尾の番号」に分ける。番号で終わらなければ `null`。 */
function numbered(value: unknown) {
  if (!isObject(value) || typeof value.id !== "string") return null;
  const match = /^(.*:)(0|[1-9]\d*)$/.exec(value.id);
  if (!match) return null;
  const { id: _, ...rest } = value;
  return { prefix: match[1]!, index: Number(match[2]), rest, key: JSON.stringify(rest) };
}

export function packCheckpoint(value: unknown): unknown {
  if (Array.isArray(value)) {
    const packed: unknown[] = [];
    for (let start = 0; start < value.length;) {
      const first = numbered(value[start]);
      let count = 1;
      while (first && start + count < value.length) {
        const next = numbered(value[start + count]);
        if (
          next?.prefix !== first.prefix ||
          next.index !== first.index + count ||
          next.key !== first.key
        )
          break;
        count++;
      }
      packed.push(
        first && count > 1
          ? ({ $run: first.rest, prefix: first.prefix, from: first.index, count } satisfies Run)
          : packCheckpoint(value[start]),
      );
      start += count;
    }
    return packed;
  }
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, packCheckpoint(item)]),
  );
}

const isRun = (value: unknown): value is Run => isObject(value) && "$run" in value;

/** まとめる前の形で保存されたものは、そのまま返る。 */
export function unpackCheckpoint(value: unknown): unknown {
  if (Array.isArray(value))
    return value.flatMap((item) =>
      isRun(item)
        ? Array.from({ length: item.count }, (_, index) => ({
            id: `${item.prefix}${item.from + index}`,
            ...item.$run,
          }))
        : [unpackCheckpoint(item)],
    );
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, unpackCheckpoint(item)]),
  );
}
