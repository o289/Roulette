import { retryAfterDelays, type Wait } from "../../../game/retry.ts";

/**
 * 1つの読み込みを全画面で共有する。失敗したら少し待って読み直し、
 * それでも失敗した結果は保存しない(次に求められた時に、もう一度読む)。
 */
export function createRetryingAsset<T>(
  load: () => Promise<T>,
  wait?: Wait,
): () => Promise<T | null> {
  let shared: Promise<T | null> | null = null;
  return () =>
    (shared ??= retryAfterDelays(load, wait).catch(() => {
      shared = null;
      return null;
    }));
}
