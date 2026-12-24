const RETRY_DELAYS_MS = [1000, 3000];

/**
 * 1つの読み込みを全画面で共有する。失敗したら少し待って読み直し、
 * それでも失敗した結果は保存しない(次に求められた時に、もう一度読む)。
 */
export function createRetryingAsset<T>(
  load: () => Promise<T>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): () => Promise<T | null> {
  let shared: Promise<T | null> | null = null;
  const attempt = async () => {
    for (let count = 0; ; count++) {
      try {
        return await load();
      } catch {
        if (count >= RETRY_DELAYS_MS.length) {
          shared = null;
          return null;
        }
        await wait(RETRY_DELAYS_MS[count]);
      }
    }
  };
  return () => (shared ??= attempt());
}
